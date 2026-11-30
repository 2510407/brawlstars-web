import { BUFFIES_BUILD, buffiesEntry, buffiesRequiresPayment, type BuffiesMachine } from './buffies-data';
import { buffiesDisplayBounds } from './buffies-geometry';
import { ClawView, type ClawSound } from './native-claw';
import { NativeUI, type NativeState } from '../core/native';
import { NativeAssets, viewport } from '../shell/native-assets';
import { nativeHeader } from '../core/native-screens';
import { updateNativeScene } from '../core/native-scene-update';
import type { ProfileStore } from '../../platform/profile/profile';
import { readProgression } from '../../platform/progression/progression';
import { localBuffiesNotificationState, localBuffiesSnapshot, readLocalBuffies } from '../../platform/progression/buffies-local';
import { encodeBuffiesNotification } from '../../platform/progression/buffies-delivery';
import { nativeHex } from '../../platform/data/native-delivery';
import type { ModelLibrary } from '../../render/actors/models';

const VIEW = { header: 94, sourceHeight: 576, paneTop: 2, paneHeight: 770,
  machineWidth: 480, machineHeight: 974, collectionScale: 0.8994140625,
  collectionWidth: 193.8307607471943, popupMargin: 16, popupGap: 32 } as const;
const INFO = { locked: 'buddy_shop_locked_screen_center', info: 'buddy_shop_info_screen_center' } as const;
const RESOURCE = { header_gem_resource: 'Diamonds', header_power_points_resource: 'PowerPoints', header_craft_resource: 'Coins', header_cosmetic_coins_resource: 'Bling' } as const;
const LOCAL_ACCOUNT = { paymentSetting192: 0 } as const;

export class BuffiesView {
  private readonly abort = new AbortController();
  private selected: string;
  private info: keyof typeof INFO | null = null;
  private infoBorn = 0;
  private animation = 0;
  private infoFrame = -1;
  private notice: string | null = null;
  private popup: { message: string; action: string; confirm?: boolean } | null = null;
  private claw: ClawView | null = null;
  private preparing = false;
  private preparation = 0;
  private tabScroll = 0;
  private contentScroll = 0;
  private lastScale = viewport().scale;
  private focusAction: string | null = null;
  constructor(private readonly root: HTMLElement, private readonly assets: NativeAssets, private readonly store: ProfileStore,
    private readonly sound: (name: string) => void, private readonly close: () => void, private readonly clawSound: (name: string) => ClawSound | undefined,
    private readonly models: ModelLibrary | null = null) {
    if (!assets.buffies) throw new Error('Buffies assets are not prepared');
    const machines = this.source.data.machines.filter(m => m.Disabled.toUpperCase() !== 'TRUE');
    if (!machines.length) throw new Error('Buffies catalogue has no active machine');
    this.selected = machines.at(-1)!.Name;
    root.addEventListener('click', this.click, { signal: this.abort.signal });
    root.addEventListener('claw-failure', event => this.clawFailed((event as CustomEvent<unknown>).detail), { signal: this.abort.signal });
    root.addEventListener('keydown', event => {
      const keyboard = event as KeyboardEvent;
      if (keyboard.key === 'Escape') { keyboard.preventDefault(); keyboard.stopPropagation(); if (!this.back()) this.close(); }
    }, { signal: this.abort.signal });
    root.addEventListener('scroll', event => {
      const node = event.target as HTMLElement;
      if (node.classList.contains('native-buffies-tabs')) this.tabScroll = node.scrollTop / this.lastScale;
      if (node.classList.contains('native-buffies-scroll')) this.contentScroll = node.scrollLeft / this.lastScale;
    }, { signal: this.abort.signal, capture: true });
    if (!this.unlocked) this.openInfo('locked'); else this.render();
  }
  private get source() { return this.assets.buffies!; }
  private get account() { return this.assets.buffiesDelivery ? localBuffiesSnapshot(this.store.value.localBuffies, this.assets.buffiesDelivery) : null; }
  private get unlocked() { return buffiesEntry(this.store.trophies, this.account?.cards.size ?? 0, false); }
  private text(key: string) {
    const value = this.assets.texts[key];
    if (value === undefined) throw new Error(`Buffies localization is missing: ${key}`);
    return value.replaceAll('\\n', '\n');
  }
  private click = (event: MouseEvent) => {
    const element = (event.target as Element).closest<HTMLElement>('[data-action]'), action = element?.dataset.action;
    if (!action?.startsWith('buffies-')) { if (this.popup) { this.popup = null; this.render(); } return; }
    event.preventDefault(); event.stopPropagation(); this.sound('ButtonClick2');
    if (action === 'buffies-info-close') { if (!this.back()) this.close(); return; }
    if (action === 'buffies-notice-close') { this.back(); return; }
    if (action === 'buffies-info') { this.openInfo('info'); return; }
    if (action === 'buffies-chances') { this.showNotice('Claw result selection and session probabilities are not connected.'); return; }
    if (action.startsWith('buffies-tab:')) {
      const name = action.slice('buffies-tab:'.length);
      if (!this.source.data.machines.some(m => m.Name === name && m.Disabled.toUpperCase() !== 'TRUE')) return;
      this.selected = name; this.contentScroll = 0; this.popup = null; this.render();
      this.root.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus({ preventScroll: true }); return;
    }
    if (action.startsWith('buffies-card:')) {
      const card = this.source.data.cards[action.slice('buffies-card:'.length)];
      if (!card) return;
      const name = this.text(this.source.data.characters[card.Target].TID);
      const key = card.MetaType === '13' ? 'TID_GADGET_BUDDY_COLLECTION_POPOVER' : card.MetaType === '15' ? 'TID_SP_BUDDY_COLLECTION_POPOVER' : 'TID_HC_BUDDY_COLLECTION_POPOVER';
      this.popup = this.popup ? null : { action, message: this.text(key).replaceAll('<NAME>', name).replaceAll('\n', ' ') };
      this.render(); if (this.popup) this.sound('Bubble_Popup_Menu_In'); return;
    }
    if (action.startsWith('buffies-hero:')) {
      const row = this.source.data.characters[action.slice('buffies-hero:'.length)]; if (!row) return;
      this.popup = this.popup ? null : { action, message: this.text('TID_SKIN_BUDDY_COLLECTION_POPOVER').replaceAll('<NAME>', this.text(row.TID)).replaceAll('\n', ' ') };
      this.render(); return;
    }
    if (action === 'buffies-draw') {
      this.popup = this.popup?.confirm ? null : { message: this.text('TID_PULL_RANDOM_BUDDY'), action, confirm: true }; this.render(); return;
    }
    if (action === 'buffies-confirm-draw' && this.popup?.confirm) { this.popup = null; void this.startClaw(); return; }
  };
  private async startClaw() {
    if (this.preparing || this.claw) return;
    this.preparing = true; const generation = ++this.preparation, selected = this.selected;
    this.popup = null; this.render(); this.root.setAttribute('aria-busy', 'true');
    let host: HTMLElement | null = null;
    try {
      if (!this.models) throw new Error('Claw brawler models are unavailable');
      const [catalogue, library] = await Promise.all([this.assets.ensureBuffiesDelivery(), this.assets.ensureBuffiesActors(), this.assets.ensureClawPresentation()]);
      let brawlerId = '';
      const result = await this.store.beginLocalBuffiesDraw(catalogue, selected, async result => {
        const source = this.assets.game.roster.find(b => b.character.Name === catalogue.cards.find(c => c.index === result.card?.index)?.character);
        if (!source) throw new Error('Claw reward brawler is unresolved'); brawlerId = source.id;
        await Promise.all([library.prepare(result), this.models!.ensure([brawlerId])]);
        if (this.abort.signal.aborted || generation !== this.preparation) throw new Error('Claw preparation was cancelled');
      }, () => !this.abort.signal.aborted && generation === this.preparation);
      if (this.abort.signal.aborted || generation !== this.preparation) return;
      const machine = this.source.data.machines.find(m => m.Name === result.machine)!; this.selected = machine.Name;
      host = document.createElement('div'); this.root.append(host);
      this.claw = new ClawView(host, this.assets, machine, () => this.header(), this.clawSound, () => this.clawFailed(), { result, library, brawlers: this.models, brawlerId,
        notification: {
          state: localBuffiesNotificationState(this.store.value.localBuffies, nativeHex(encodeBuffiesNotification(result.notification)), catalogue),
          persist: action => this.store.recordLocalBuffiesNotification(catalogue, encodeBuffiesNotification(result.notification), action),
        },
        finish: async () => { await this.store.finishLocalBuffiesDraw(catalogue, encodeBuffiesNotification(result.notification)); if (this.abort.signal.aborted || generation !== this.preparation) return; this.claw?.dispose(); this.claw = null; this.render(); } });
      for (const child of this.root.children) if (child !== host) { child.setAttribute('inert', ''); child.setAttribute('hidden', ''); }
    } catch (error) { host?.remove(); if (!this.abort.signal.aborted && generation === this.preparation) this.clawFailed(error); }
    finally { if (generation === this.preparation) { this.preparing = false; this.root.removeAttribute('aria-busy'); } }
  }
  private clawFailed(error?: unknown) {
    this.claw?.dispose(); this.claw = null;
    this.showNotice(error instanceof Error ? error.message : 'This machine cannot open a reward yet. Your resources are unchanged.');
  }
  private openInfo(kind: keyof typeof INFO) {
    cancelAnimationFrame(this.animation); this.animation = 0;
    this.focusAction = (document.activeElement as HTMLElement | null)?.dataset.action ?? null;
    this.info = kind; this.infoBorn = performance.now(); this.infoFrame = -1; this.popup = null; this.render();
    this.sound('sfx_brawl_club_league_new_season_jingle_01');
    const tick = () => {
      if (!this.info || this.abort.signal.aborted) return;
      this.drawInfo();
      const clip = this.source.native.data.clips[this.source.native.data.exports[INFO[this.info]]];
      if (this.infoFrame < clip.frames.length - 1) this.animation = requestAnimationFrame(tick);
      else this.animation = 0;
    };
    this.animation = requestAnimationFrame(tick);
  }
  private showNotice(message: string) {
    this.focusAction = (document.activeElement as HTMLElement | null)?.dataset.action ?? null;
    this.notice = message; this.popup = null; this.render();
    this.root.querySelector<HTMLElement>('[data-action=buffies-notice-close]')?.focus({ preventScroll: true });
  }
  back() {
    if (this.preparing) { ++this.preparation; this.preparing = false; this.root.removeAttribute('aria-busy'); this.render(); return true; }
    if (this.claw) { this.claw.dispose(); this.claw = null; this.render(); return true; }
    if (this.notice) { this.notice = null; this.render(); this.restoreFocus(); return true; }
    if (this.popup) { this.popup = null; this.render(); return true; }
    if (this.info) {
      if (this.info === 'locked') return false;
      this.info = null; cancelAnimationFrame(this.animation); this.animation = 0; this.render(); this.restoreFocus(); return true;
    }
    return false;
  }
  private restoreFocus() {
    if (this.focusAction) [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(n => n.dataset.action === this.focusAction)?.focus({ preventScroll: true });
  }
  private infoState() {
    const root = INFO[this.info!], { native } = this.source, state = this.assets.state(native, root);
    state.frames.set(root, this.infoFrame);
    state.actions.set(root + '/ok_button', 'buffies-info-close');
    state.actions.set(root + '/claw_chances_button', 'buffies-chances');
    if (this.info === 'locked') state.text.set(root + '/trophies_required/txt', String(BUFFIES_BUILD.trophyFallback));
    return state;
  }
  private drawInfo() {
    if (!this.info) return;
    const { native } = this.source, root = INFO[this.info], clip = native.data.clips[native.data.exports[root]], { width, height } = viewport();
    const frame = Math.min(clip.frames.length - 1, Math.floor((performance.now() - this.infoBorn) / 1000 * clip.fps));
    if (frame === this.infoFrame) return;
    this.infoFrame = frame;
    const host = this.root.querySelector<HTMLElement>('.native-buffies-info-art');
    if (host) updateNativeScene(host, native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], this.infoState(), 'buffies-info-'));
  }
  private header() {
    const { native } = this.source, { width } = viewport(), roots = ['buddy_shop_screen_hud_top_left', 'buddy_shop_screen_hud_top_right'];
    const state = this.assets.state(native, roots[0]);
    const right = this.assets.state(native, roots[1]);
    for (const entry of native.describe(roots[1], 8)) {
      const parts = entry.path.split('/'), leaf = parts.at(-1)!;
      if (leaf === 'value_txt') {
        const header = parts.find(p => p in RESOURCE) as keyof typeof RESOURCE | undefined;
        if (header) right.text.set(entry.path, String(readProgression(this.store.value.progression)?.balances[RESOURCE[header]] ?? '?'));
      }
      if (leaf === 'button_info_collab') right.actions.set(entry.path, 'buffies-info');
    }
    const leftMarkup = native.renderViewport(width, VIEW.header, [{ name: roots[0], x: 0, y: 0 }], state);
    const rightMarkup = native.renderViewport(width, VIEW.header, [{ name: roots[1], x: width, y: 0 }], right);
    return nativeHeader(this.assets, '').replace('</div>', leftMarkup + rightMarkup + '</div>');
  }
  private collection(machine: BuffiesMachine) {
    const { native, icons, portraits, data } = this.source, root = 'buddy_shopcollected_trio', state: NativeState = this.assets.state(native, root);
    state.fragments = new Map();
    const owned = this.account?.cards ?? new Set<string>();
    state.text!.set(root + '/collected_current_txt', this.text('TID_BUDDY_SHOP_COLLECTED_OUT_OF').replaceAll('<AMOUNT>', String(machine.BuddyCards.filter(name => owned.has(name)).length)).replaceAll('<TOTAL>', String(machine.BuddyCards.length)));
    machine.Characters.forEach((name, index) => {
      const path = `${root}/brawler_icon_${index + 1}`;
      state.fragments!.set(path + '/icon_ph', portraits.fragment(data.characters[name].IconExportName + '_small'));
      state.actions!.set(path, 'buffies-hero:' + name);
    });
    for (const name of machine.BuddyCards) {
      const card = data.cards[name], index = machine.Characters.indexOf(card.Target), type = BUFFIES_BUILD.cardTypes[Number(card.MetaType) as keyof typeof BUFFIES_BUILD.cardTypes];
      const path = `${root}/brawler_${index + 1}/buddy_${type}`;
      state.frames!.set(path, owned.has(name) ? 'collected' : 'available'); state.fragments.set(path + '/icon', icons.fragment(card.IconExportName));
      state.actions!.set(path, 'buffies-card:' + name);
    }
    return native.fragment(root, state);
  }
  private machine(machine: BuffiesMachine) {
    const { native } = this.source, root = machine.ClawMachinePanelExportName, state: NativeState = this.assets.state(native, root);
    state.frames!.set(root, 'ready'); state.fragments = new Map([[root + '/collected', this.collection(machine)]]);
    state.hidden!.add(root + '/collected_bling'); state.hidden!.add(root + '/watch_button');
    state.actions!.set(root + '/buy_button', 'buffies-draw');
    state.hidden!.add(root + '/deterministic_ph'); state.hidden!.add(root + '/trophy_lock');
    const prices = Object.fromEntries(machine.GachaPrice.map(v => v.split('#')));
    const balance = readProgression(this.store.value.progression)?.balances;
    const paid = buffiesRequiresPayment(LOCAL_ACCOUNT.paymentSetting192, this.account?.paymentMarker73 ?? (readLocalBuffies(this.store.value.localBuffies)?.draws.length ? 1 : 0));
    state.frames!.set(root + '/buy_button', !paid ? 'free_pull' : balance && balance.PowerPoints >= Number(prices.POWER_POINTS) && balance.Coins >= Number(prices.COINS) ? 'enough_pp_and_coins' : 'missing_pp_and_coins');
    for (const [child, value, enough] of [['price_pp', prices.POWER_POINTS, balance && balance.PowerPoints >= Number(prices.POWER_POINTS)], ['price', prices.COINS, balance && balance.Coins >= Number(prices.COINS)]] as const) {
      if (!value || !/^\d+$/.test(value)) throw new Error(`Buffies price is unresolved: ${machine.Name}/${child}`);
      state.text!.set(`${root}/buy_button/${child}/txt`, `<c${enough ? 'ffffff' : 'ff0000'}>${value}</c>`);
    }
    return { root, state };
  }
  render() {
    if (this.abort.signal.aborted) return;
    if (this.claw) { this.claw.resize(); return; }
    if (!this.unlocked && !this.info) { this.openInfo('locked'); return; }
    const focus = (document.activeElement as HTMLElement | null)?.dataset.action;
    const { native, tabIcons, data } = this.source, { width, height, scale } = viewport(); this.lastScale = scale;
    let content = this.assets.backdrop();
    if (this.unlocked) {
      const machine = data.machines.find(m => m.Name === this.selected)!;
      const parent = data.configs.buddy_shop_tab_parent.custom!;
      const sidebar = parent.float.width, [firstX, firstY] = parent.vector2.first_tab_pos, [stepX, stepY] = parent.vector2.tab_step;
      const boards = this.machine(machine), collectionWidth = VIEW.collectionWidth * VIEW.collectionScale;
      const rowWidth = Math.max(width, sidebar + VIEW.machineWidth + collectionWidth);
      const body = native.render(rowWidth, height, [{ name: boards.root, x: sidebar + collectionWidth + VIEW.machineWidth / 2,
        y: height / 2 - VIEW.sourceHeight / 2 + VIEW.paneTop + VIEW.machineHeight / 2 }], boards.state);
      const bg = this.assets.state(native, 'buddy_shop_screen_center'); bg.hidden.add('buddy_shop_screen_center/reference_size'); bg.hidden.add('buddy_shop_screen_center/scroll_area');
      content = native.renderViewport(width, height, [{ name: 'buddy_shop_screen_center', x: width / 2, y: height / 2 }], bg)
        + `<div class="native-buffies-scroll" style="top:${VIEW.header * scale}px"><div style="position:relative;width:${rowWidth * scale}px;height:${height * scale}px;top:${-VIEW.header * scale}px">${body}</div></div>`;
      const tabs = data.machines.filter(m => m.Disabled.toUpperCase() !== 'TRUE').reverse().map((row, i) => {
        const root = 'buddy_shop_tab', s: NativeState = this.assets.state(native, root); s.fragments = new Map();
        s.frames!.set(root + '/button_navi_shop', row.Name === this.selected ? 'ready' : 'idle');
        s.actions!.set(root, 'buffies-tab:' + row.Name);
        s.hidden!.add(root + '/button_navi_shop/notification');
        row.Characters.forEach((name, j) => {
          const path = `${root}/button_navi_shop/brawler_icon_${j + 1}/ph`, icon = data.tabIcons[name], graph = tabIcons[icon.IconSWF];
          const clip = graph.data.clips[graph.data.exports[icon.IconExportName]], pose = clip.labels.still ?? clip.frames.length - 1;
          const pictoState: NativeState = { frames: new Map([[icon.IconExportName, pose]]) };
          const placeholder = native.describe(root, 4).find(e => e.path === path)!;
          const oldBounds = native.sourceBounds(placeholder.id), newBounds = buffiesDisplayBounds(graph.data, graph.data.exports[icon.IconExportName], pose);
          const parentClip = native.data.clips[native.describe(root, 3).find(e => e.path === path.slice(0, path.lastIndexOf('/')))!.id];
          const child = parentClip.names.indexOf('ph'), placement = native.data.matrices[parentClip.frames[0].find(e => e[0] === child)![1]];
          const fit = (oldBounds[3] - oldBounds[1]) * placement[3] / (newBounds[3] - newBounds[1]);
          s.transforms!.set(path, [fit, 0, 0, fit, placement[4], placement[5]]);
          s.fragments!.set(path, graph.fragment(icon.IconExportName, pictoState));
        });
        return native.render(sidebar, firstY + stepY * (data.machines.length + 1), [{ name: root, x: firstX + sidebar / 2 + i * stepX, y: firstY + stepY / 2 + i * stepY }], s);
      }).join('');
      const tabHeight = firstY + stepY * (data.machines.length + 1);
      content += `<div class="native-buffies-tabs" role="group" aria-label="Buffies machines" style="width:${sidebar * scale}px"><div style="position:relative;width:${sidebar * scale}px;height:${tabHeight * scale}px">${tabs}</div></div>` + this.header();
    }
    const info = this.info ? '<div class="native-buffies-info" role="group" aria-label="Buffies information"><div class="native-buffies-info-art"></div></div>' : '';
    this.root.innerHTML = content + info + (this.notice ? this.noticeMarkup() : '');
    if (this.info) {
      this.infoFrame = -1; this.drawInfo();
      for (const child of this.root.children) if (!child.classList.contains('native-buffies-info') && !child.classList.contains('native-buffies-notice')) child.setAttribute('inert', '');
    }
    this.root.querySelector<HTMLElement>('.native-buffies-tabs')?.scrollTo(0, this.tabScroll * scale);
    this.root.querySelector<HTMLElement>('.native-buffies-scroll')?.scrollTo(this.contentScroll * scale, 0);
    if (this.notice) {
      for (const child of this.root.children) if (!child.classList.contains('native-buffies-notice')) child.setAttribute('inert', '');
    } else if (focus) [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(n => n.dataset.action === focus)?.focus({ preventScroll: true });
    if (this.popup) this.renderPopup();
  }
  private noticeMarkup() {
    const native = this.assets.ui, root = 'popup_generic', state = this.assets.state(native, root), { width, height } = viewport();
    for (const name of ['button_no', 'button_yes', 'button_negative']) state.hidden.add(root + '/' + name);
    state.text.set(root + '/title_txt', this.text('TID_BUDDY_TITLE')); state.text.set(root + '/txt', this.notice!);
    state.text.set(root + '/button_ok/txt', 'OK'); state.actions.set(root + '/button_ok', 'buffies-notice-close'); state.actions.set(root + '/button_close', 'buffies-notice-close');
    return `<div class="native-buffies-notice" role="alertdialog">${native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state)}</div>`;
  }
  private renderPopup() {
    const target = [...this.root.querySelectorAll<SVGGraphicsElement>('[data-action]')].find(n => n.dataset.action === this.popup!.action);
    if (!target) { this.popup = null; return; }
    const rect = target.getBoundingClientRect(), { width, height, scale } = viewport(), native = this.source.common, confirm = this.popup!.confirm;
    const root = 'popover_9slice', state = this.assets.state(native, root);
    state.hidden.add(root + '/fill');
    const textNative = confirm ? this.source.clawCommon : native, textRoot = confirm ? 'popover_text_center' : 'popover_text_left';
    const textId = textNative.describe(textRoot, 1).find(e => e.path.endsWith('/text'))!.id, original = textNative.data.texts[textId];
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!; ctx.font = `${original.font_size}px Lilita`;
    const words = this.popup!.message.split(/\s+/), lines: string[] = []; let line = '';
    for (const word of words) { if (line && ctx.measureText(line + ' ' + word).width > original.right - original.left) { lines.push(line); line = word; } else line = line ? line + ' ' + word : word; }
    if (line) lines.push(line);
    const textHeight = original.bottom - original.top + Math.max(0, lines.length - 1) * original.font_size * 1.14;
    const textGraph = new NativeUI({ ...textNative.data, texts: { ...textNative.data.texts, [textId]: { ...original, bottom: original.top + textHeight } } });
    const textState = this.assets.state(textGraph, textRoot); textState.text.set(textRoot + '/text', lines.join('\n'));
    const textBounds = buffiesDisplayBounds(textGraph.data, textGraph.data.exports[textRoot]);
    const button = 'price_button2', buttonBounds = confirm ? textNative.sourceBounds(textNative.data.exports[button]) : [0, 0, 0, 0], buttonHeight = buttonBounds[3] - buttonBounds[1];
    const contentHeight = textHeight + buttonHeight;
    const bw = Math.max(original.right - original.left, buttonBounds[2] - buttonBounds[0]) + VIEW.popupMargin * 2, bh = contentHeight + VIEW.popupMargin * 2;
    const clip = native.data.clips[native.data.exports[root]], bubble = clip.children[clip.names.indexOf('bubble')], bounds = native.sourceBounds(bubble);
    state.transforms.set(root + '/bubble', [bw / (bounds[2] - bounds[0]), 0, 0, bh / (bounds[3] - bounds[1]), 0, -VIEW.popupGap - contentHeight / 2]);
    state.transforms.set(root + '/wick', [1, 0, 0, 1, 0, 1.5]);
    const x = Math.max(bw / 2, Math.min(width - bw / 2, (rect.x + rect.width / 2) / scale)), y = Math.max(bh + VIEW.popupGap, rect.y / scale);
    const container = document.createElement('div'); container.className = 'native-buffies-popover'; container.setAttribute('role', 'status');
    container.innerHTML = native.renderViewport(width, height, [{ name: root, x, y }], state)
      + textGraph.renderViewport(width, height, [{ name: textRoot, x: x - (textBounds[0] + textBounds[2]) / 2, y: y - VIEW.popupGap - contentHeight - textBounds[1] }], textState);
    if (confirm) {
      container.classList.add('native-buffies-confirm'); container.setAttribute('role', 'dialog');
      const s = this.assets.state(textNative, button), clip = textNative.data.clips[textNative.data.exports[button]];
      for (const name of clip.names) if (name && name !== 'price_free') s.hidden.add(button + '/' + name);
      s.text.set(button + '/price_free/txt', this.text('TID_CONFIRM_YES')); s.actions.set(button, 'buffies-confirm-draw');
      container.innerHTML += textNative.renderViewport(width, height, [{ name: button, x, y: y - VIEW.popupGap - buttonHeight / 2 }], s);
    }
    this.root.append(container);
  }
  dispose() { this.claw?.dispose(); this.claw = null; cancelAnimationFrame(this.animation); this.abort.abort(); this.root.replaceChildren(); }
}
