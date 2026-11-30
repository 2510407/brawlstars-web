import { NativeUI, type NativeData } from '../core/native';
import { viewport } from '../shell/native-assets';
import type { Profile } from '../../platform/profile/profile';
import type { BrawlerData, Row } from '../../game/core/types';
import { buildRecordsCatalogue, recordGroupProgress, type RecordGroup } from './records-catalogue';
import { passHeaderSide } from './pass-screen-layout';
import { escape } from '../core/icons';
import { NativeTextPopover } from '../core/native-text-popover';
import { NativeMotionPlayer, type NativeLoop } from '../core/native-motion';

export const RECORDS_BUILD = {
  source: 'f6042f86059ba0918183f5f36bf56c93e8ef891351d760a589756fe265860e80',
  graph: { path: '/assets/native/records/ui.json', sha256: 'ef95bc1b6f2cd421c1adb75f42fdde3ea57eed0b3172f15fb988a21e0b53a639' },
  data: { path: '/assets/native/records/data.json', sha256: 'd799c61443b6e41924e3cd474af4a3e3e5dffa138138f6812e5056bd52f3db18' },
  roots: { center: 270, item: 261, header: 158, information: 793 },
  information: { frames: 63, fps: 60, soundLabel: 'sfx_brawl_club_league_new_season_jingle_01', soundEvent: 'brawl_club_league_new_season_jingle_01' },
} as const;
const VIEW = { top: 172, bottom: 14, gap: 12, rowWidth: 1000, rowHeight: 128, overscan: 2, tabHitPadding: 8 } as const;
export interface RecordsData {
  source: { sceneSha256: string; csvSha256: Record<string, string> };
  records: Row[]; levels: Row[]; modes: Row[]; texts: { EN: Record<string, string>; FR: Record<string, string> };
}
export interface RecordsAssets { native: NativeUI; data: RecordsData; tooltipNative?: NativeUI }

export function validateRecords(graph: NativeData, data: RecordsData): RecordsAssets {
  if (graph.source.sourceSha256 !== RECORDS_BUILD.source || graph.source.unresolved.length || data.source.sceneSha256 !== RECORDS_BUILD.source)
    throw new Error('Records source build changed');
  for (const [name, id] of Object.entries({ records_center: 270, records_item: 261, records_screen_header: 158, records_info_screen_center: 793 }))
    if (graph.exports[name] !== id || !graph.clips[id]) throw new Error(`Records export missing: ${name}`);
  if (data.records.length !== 977 || data.levels.length !== 13) throw new Error('Records tables are incomplete');
  const native = new NativeUI(graph);
  for (const [root, names] of [['records_screen_header', ['button_back', 'button_home', 'header_achievements_info_button']],
    ['records_item', ['tab1', 'achievement_name_txt', 'achievement_description_txt', 'achievement_progress']],
    ['records_info_screen_center', ['ok_button']]] as const) {
    const paths = new Set(native.describe(root, 1).map(item => item.path));
    for (const name of names) if (!paths.has(`${root}/${name}`)) throw new Error(`Records binding missing: ${root}/${name}`);
  }
  return { native, data };
}

function state(native: NativeUI, root: string, texts: Record<string, string>) {
  const result = { loops: new Map<string, NativeLoop>(), hidden: new Set<string>(), frames: new Map<string, string | number>(), text: new Map<string, string>(),
    actions: new Map<string, string>(), transforms: new Map<string, [number, number, number, number, number, number]>() };
  for (const entry of native.describe(root, 16)) {
    const leaf = entry.path.split('/').at(-1)!;
    if (leaf.startsWith('TID_') && texts[leaf]) result.text.set(entry.path, texts[leaf].replace(/\\n/g, '\n'));
  }
  return result;
}

export function recordsInformationNative(native: NativeUI): NativeUI {
  const id = native.data.exports.records_info_screen_center, clip = native.data.clips[id];
  if (!clip || clip.frames.length !== RECORDS_BUILD.information.frames || clip.fps !== RECORDS_BUILD.information.fps
    || clip.labels[RECORDS_BUILD.information.soundLabel] !== 0) throw new Error('Records information timeline changed');
  const accountReward = clip.names.indexOf('max_rewards');
  if (accountReward < 0) throw new Error('Records account reward binding missing');
  const frames = clip.frames.map(frame => frame.filter(element => element[0] !== accountReward));
  return new NativeUI({ ...native.data, clips: { ...native.data.clips, [id]: { ...clip, frames } } });
}

export function recordsItemMarkup(native: NativeUI, texts: Record<string, string>, group: RecordGroup, profile: Profile, requestedTier: number) {
  const root = 'records_item', selected = Math.max(0, Math.min(group.tiers.length - 1, requestedTier)), tier = group.tiers[selected];
  if (!tier) throw new Error('Record has no tiers');
  const current = recordGroupProgress(group, profile), output = state(native, root, texts);
  output.frames.set(root, `${Math.min(5, group.tiers.length)}${group.tiers.length === 1 ? 'tab' : 'tabs'}`);
  output.text.set(root + '/achievement_name_txt', tier.title);
  output.text.set(root + '/achievement_description_txt', tier.unresolved.length ? '' : tier.description);
  for (const name of ['notification_new', 'icon_lock', 'boundry', 'emoji_ph', 'game_mode_ph', 'game_mode_small_ph', 'collection_ph']) output.hidden.add(`${root}/${name}`);
  output.hidden.add(root + '/rewards');
  if (current.value === null) output.hidden.add(root + '/achievement_progress');
  else {
    output.text.set(root + '/achievement_progress/value_txt', `${current.value} / ${tier.target}`);
    const bar = native.describe(root, 3).find(entry => entry.path === root + '/achievement_progress/bar')!;
    output.frames.set(bar.path, Math.floor(Math.min(1, current.value / tier.target) * (native.data.clips[bar.id].frames.length - 1)));
  }
  for (let index = 0; index < Math.min(5, group.tiers.length); index++) {
    const path = `${root}/tab${index + 1}`;
    output.frames.set(path, index === selected ? 'selected' : 'not_selected');
    output.actions.set(path + '/tier_counter', `records-tier:${group.id}:${index}`);
    for (const name of ['base_claimed', 'base_locked', 'base_claim', 'claimed', 'locked', 'claim']) output.hidden.add(`${path}/${name}`);
    if (index !== selected) output.hidden.add(path + '/active');
    for (const entry of native.describe(root, 4)) if (entry.path.startsWith(path + '/tier_counter/') && native.data.texts[entry.id]) output.text.set(entry.path, String(index + 1));
  }
  return native.render(VIEW.rowWidth, VIEW.rowHeight, [{ name: root, x: VIEW.rowWidth / 2, y: VIEW.rowHeight / 2 }], output);
}

export class RecordsView {
  private readonly abort = new AbortController();
  private readonly groups: RecordGroup[];
  private readonly texts: Record<string, string>;
  private readonly selected = new Map<string, number>();
  private scroll = 0;
  private rowVersion = 0;
  private rowContainer: HTMLElement | null = null;
  private rowWindow = '';
  private info = false;
  private tooltip: NativeTextPopover | null = null;
  private readonly infoNative: NativeUI;
  private infoMotion: NativeMotionPlayer | null = null;
  private focusAction: string | null = null;
  constructor(private readonly root: HTMLElement, private readonly source: RecordsAssets, private readonly profile: Profile,
    roster: BrawlerData[], private readonly sound: (name: string) => void) {
    this.infoNative = recordsInformationNative(source.native);
    this.texts = source.data.texts.EN;
    this.groups = buildRecordsCatalogue(source.data.records, this.texts, roster, source.data.modes);
    if (!this.groups.length) throw new Error('Records catalogue has no valid entries');
    root.dataset.recordsStatus = 'local-catalogue';
    root.addEventListener('click', this.click, { signal: this.abort.signal });
    root.addEventListener('pointerdown', event => {
      if (this.tooltip && !(event.target as Element).closest('[data-action="records-tooltip"]')) this.closeTooltip();
    }, { capture: true, signal: this.abort.signal });
    root.addEventListener('scroll', event => {
      if ((event.target as HTMLElement).classList?.contains('native-records-scroll')) {
        this.scroll = (event.target as HTMLElement).scrollTop; this.drawRows();
      }
    }, { capture: true, signal: this.abort.signal });
    this.render();
  }
  private click = (event: MouseEvent) => {
    const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (!action?.startsWith('records-')) return;
    event.stopPropagation(); this.sound('ButtonClick2');
    if (action === 'records-tooltip') {
      if (this.tooltip) { this.closeTooltip(); return; }
      const target = (event.target as Element).closest<HTMLElement>('[data-action]')!;
      if (!this.source.tooltipNative) throw new Error('Records tooltip assets are unavailable');
      this.tooltip = new NativeTextPopover(this.root, this.source.tooltipNative, this.texts.TID_RECORDS_PROGRESS_BAR_TOOLTIP, target);
      this.tooltip.render();
      target.setAttribute('aria-expanded', 'true'); return;
    }
    if (action === 'records-info') {
      this.closeTooltip(); this.focusAction = action; this.info = true; this.render();
      this.infoMotion = new NativeMotionPlayer(this.root, true);
      this.sound(RECORDS_BUILD.information.soundEvent);
      this.root.querySelector<HTMLElement>('[data-action="records-info-close"]')?.focus({ preventScroll: true });
    } else if (action === 'records-info-close') this.back();
    else if (action.startsWith('records-tier:')) {
      const split = action.lastIndexOf(':'), id = action.slice('records-tier:'.length, split), index = Number(action.slice(split + 1));
      const group = this.groups.find(entry => entry.id === id);
      if (!group || !Number.isInteger(index) || !group.tiers[index]) return;
      this.selected.set(id, index); ++this.rowVersion; this.drawRows();
      [...this.root.querySelectorAll<SVGElement>('[data-action]')].find(node => node.dataset.action === action)?.focus({ preventScroll: true });
    }
  };
  back() {
    if (this.tooltip) { this.closeTooltip(true); return true; }
    if (!this.info) return false;
    this.infoMotion?.dispose(); this.infoMotion = null;
    this.info = false; this.render();
    [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === this.focusAction)?.focus({ preventScroll: true });
    return true;
  }
  private closeTooltip(focus = false) {
    this.tooltip?.dispose(); this.tooltip = null;
    const target = this.root.querySelector<HTMLElement>('[data-action="records-tooltip"]');
    target?.setAttribute('aria-expanded', 'false'); if (focus) target?.focus({ preventScroll: true });
  }
  private drawRows() {
    const container = this.root.querySelector<HTMLElement>('.native-records-items');
    if (!container || this.abort.signal.aborted) return;
    const active = container.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.action : undefined;
    const { scale } = viewport(), step = (VIEW.rowHeight + VIEW.gap) * scale;
    const scroller = container.parentElement!, start = Math.max(0, Math.floor(this.scroll / step) - VIEW.overscan);
    const end = Math.min(this.groups.length, Math.ceil((this.scroll + scroller.clientHeight) / step) + VIEW.overscan);
    container.style.height = `${this.groups.length * step}px`;
    const key = `${start}:${end}:${scale}:${this.rowVersion}`;
    if (this.rowContainer === container && this.rowWindow === key) return;
    this.rowContainer = container; this.rowWindow = key;
    container.innerHTML = this.groups.slice(start, end).map((group, offset) => `<div class="native-records-item" data-record-id="${escape(group.id)}" style="top:${(start + offset) * step}px;width:${VIEW.rowWidth * scale}px;height:${VIEW.rowHeight * scale}px">${recordsItemMarkup(this.source.native, this.texts, group, this.profile, this.selected.get(group.id) ?? 0)}</div>`).join('');
    for (const element of container.querySelectorAll<HTMLElement>('[data-action]')) {
      const action = element.dataset.action!, split = action.lastIndexOf(':'), id = action.slice('records-tier:'.length, split), tierIndex = Number(action.slice(split + 1));
      const group = this.groups.find(group => group.id === id);
      if (group?.tiers[tierIndex]) {
        element.setAttribute('aria-label', `Tier ${tierIndex + 1}: ${group.tiers[tierIndex].title}`);
        element.setAttribute('aria-pressed', String((this.selected.get(id) ?? 0) === tierIndex));
        const bounds = (element as unknown as SVGGraphicsElement).getBBox(), pad = VIEW.tabHitPadding;
        const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        hit.setAttribute('x', String(bounds.x - pad)); hit.setAttribute('y', String(bounds.y - pad));
        hit.setAttribute('width', String(bounds.width + pad * 2)); hit.setAttribute('height', String(bounds.height + pad * 2));
        hit.setAttribute('fill', 'transparent'); hit.setAttribute('data-records-hit', 'counter'); element.append(hit);
      }
    }
    if (active) {
      const replacement = [...container.querySelectorAll<SVGElement>('[data-action]')].find(node => node.dataset.action === active);
      if (replacement) replacement.focus({ preventScroll: true });
      else { scroller.tabIndex = -1; scroller.focus({ preventScroll: true }); }
    }
  }
  render() {
    if (this.abort.signal.aborted) return;
    const { native } = this.source, { width, height, scale } = viewport();
    const hadTooltip = this.tooltip !== null; this.closeTooltip();
    const activeAction = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.action : undefined;
    const center = state(native, 'records_center', this.texts), header = state(native, 'records_screen_header', this.texts);
    center.hidden.add('records_center/scroll_area');
    header.hidden.add('records_screen_header/header_achievements_progress');
    header.actions.set('records_screen_header/button_back', 'close'); header.actions.set('records_screen_header/button_home', 'lobby');
    header.actions.set('records_screen_header/header_achievements_info_button', 'records-info');
    header.actions.set('records_screen_header/header_achievements_tier_info_button', 'records-tooltip');
    const clip = native.data.clips[native.data.exports.records_screen_header];
    for (const [index, matrix] of clip.frames[0]) {
      const name = clip.names[index], original = [...native.data.matrices[matrix]] as [number, number, number, number, number, number];
      if (name === 'button_back' || name === 'button_home') {
        [original[4], original[5]] = passHeaderSide(width, original[4], original[5], name === 'button_back' ? 'left' : 'right');
        header.transforms.set('records_screen_header/' + name, original);
      } else if (name === 'header_bgr') {
        original[0] *= width / 1024; header.transforms.set('records_screen_header/' + name, original);
      }
    }
    const title = state(native, 'records_hud_top_left', this.texts);
    title.hidden.add('records_hud_top_left/season_banner');
    this.root.style.setProperty('--ui-scale', String(scale));
    this.root.innerHTML = `<div class="native-records-background">${native.renderViewport(width, height, [{ name: 'records_center', x: width / 2, y: height / 2 }], center)}</div>`
      + `<div class="native-records-scroll" style="top:${VIEW.top * scale}px;bottom:${VIEW.bottom * scale}px"><div class="native-records-items"></div></div>`
      + `<div class="native-records-header">${native.renderViewport(width, height, [{ name: 'records_hud_top_left', x: 0, y: 0 }], title)}${native.renderViewport(width, height, [{ name: 'records_screen_header', x: width / 2, y: 0 }], header)}</div>`;
    const scroller = this.root.querySelector<HTMLElement>('.native-records-scroll')!;
    this.root.querySelector<HTMLElement>('.native-records-items')!.style.height = `${this.groups.length * (VIEW.rowHeight + VIEW.gap) * scale}px`;
    scroller.scrollTop = this.scroll; this.scroll = scroller.scrollTop; this.drawRows();
    if (this.info) {
      const layer = document.createElement('div'); layer.className = 'native-records-information';
      {
        const name = 'records_info_screen_center', output = state(this.infoNative, name, this.texts);
        output.loops.set(name, { first: 0, last: RECORDS_BUILD.information.frames - 1, once: true });
        output.actions.set(name + '/ok_button', 'records-info-close');
        layer.innerHTML = this.infoNative.renderViewport(width, height, [{ name, x: width / 2, y: height / 2 }], output);
      }
      this.root.append(layer);
    }
    if (hadTooltip && this.source.tooltipNative) {
      const target = this.root.querySelector<HTMLElement>('[data-action="records-tooltip"]')!;
      this.tooltip = new NativeTextPopover(this.root, this.source.tooltipNative, this.texts.TID_RECORDS_PROGRESS_BAR_TOOLTIP, target);
      this.tooltip.render();
      target.setAttribute('aria-expanded', 'true');
    }
    if (activeAction) [...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === activeAction)?.focus({ preventScroll: true });
  }
  dispose() { this.infoMotion?.dispose(); this.infoMotion = null; this.closeTooltip(); this.abort.abort(); }
}
