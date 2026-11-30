import { NativeUI } from '../core/native';
import { viewport, type NativeAssets } from '../shell/native-assets';
import type { SelectorAssets } from './skin-selector-assets';
import { layoutSkinSelector, type SkinSelectorLayout } from './skin-selector-layout';
import type { SelectorChoice } from '../../platform/profile/skin-selector-account';
import { decodeHeroSkinTitle } from './hero-skin-title';
import { skinSelectorPortraitArea } from './skin-selector-portrait-area';

const ROOT = 'skin_selector_item_container';
const ACTOR = ROOT + '/reward_item/hero_ph';

export class NativeSkinSelectorView {
  get active() { return !this.disposed && this.host.isConnected && this.host.open; }
  private readonly abort = new AbortController();
  private readonly portraits = new Map<string, string>();
  private readonly labels = new Map<string, string>();
  private readonly cards = new Map<string, HTMLButtonElement>();
  private scrollTop = 0;
  private paintScale = 1;
  private disposed = false;
  private list: HTMLElement | null = null;
  private layout!: SkinSelectorLayout;
  readonly actorBounds: [number, number, number, number];
  readonly actorReferenceBounds: readonly [number, number, number, number];

  constructor(private readonly host: HTMLDialogElement, private readonly assets: NativeAssets,
    private readonly scenes: SelectorAssets, private readonly brawlerName: string, private choices: SelectorChoice[],
    private readonly equip: (skinName: string) => void,
    private readonly random: { enabled: () => boolean; toggle: () => void; included: (name: string) => boolean; toggleSkin: (name: string) => void }) {
    const actor = scenes.standard.findPath(ACTOR);
    if (actor !== 31150) throw new Error('Skin selector actor slot changed');
    const area = skinSelectorPortraitArea(scenes.standard.data);
    this.actorBounds = [...area.image]; this.actorReferenceBounds = area.reference;
    this.host.addEventListener('click', event => {
      const toggle = (event.target as Element).closest('[data-action="toggle-random-skin"]');
      if (toggle && this.host.contains(toggle)) { event.stopPropagation(); this.random.toggle(); return; }
      const button = (event.target as Element).closest<HTMLElement>('[data-selector-skin]');
      if (!button || !this.host.contains(button)) return;
      event.stopPropagation();
      const choice = this.choices.find(row => row.name === button.dataset.selectorSkin);
      if (choice?.canEquip && this.random.enabled()) { this.random.toggleSkin(choice.name); return; }
      if (choice?.canEquip && !choice.active) this.equip(choice.name);
    }, { signal: this.abort.signal });
    this.render();
  }

  private frame(choice: SelectorChoice) {
    if (choice.canEquip && this.random.enabled()) return this.random.included(choice.name) ? 'selected_random' : 'banned_random';
    return choice.active ? 'selected' : choice.canEquip ? 'available' : 'locked';
  }
  private card(choice: SelectorChoice) {
    const native = new NativeUI(this.scenes.standard.data), frame = this.frame(choice);
    const clip = native.data.clips[native.data.exports[ROOT]];
    const bounds = native.sourceBounds(native.data.exports[ROOT], clip.labels[frame]);
    const state = this.assets.state(native, ROOT);
    state.frames.set(ROOT, frame);
    for (const icon of ['icon_check', 'icon_random', 'icon_ban']) state.frames.set(ROOT + '/' + icon, 'idle');
    const label = this.labels.get(choice.name) ?? (choice.tid ? this.assets.texts[choice.tid] : undefined);
    state.text.set(ROOT + '/reward_item/title_txt', decodeHeroSkinTitle(label ?? (choice.isBaseSkin ? this.brawlerName : choice.name)).toUpperCase());
    const href = this.portraits.get(choice.name);
    if (href) {
      const [x, y, right, bottom] = this.actorBounds;
      state.images.set(ACTOR, { href, x, y, width: right - x, height: bottom - y });
    } else state.hidden.add(ACTOR);
    return { bounds, svg: native.render(bounds[2] - bounds[0], bounds[3] - bounds[1],
      [{ name: ROOT, x: -bounds[0], y: -bounds[1] }], state) };
  }

  private footer() {
    const { width, height } = viewport(), root = 'random_skin_screen_hud_bottom_left';
    const state = this.assets.state(this.scenes.popup, root);
    state.frames.set(root, 12);
    const toggle = root + '/random_switch/random_toggle';
    state.frames.set(toggle, this.random.enabled() ? 'active' : 'inactive');
    state.actions.set(toggle, 'toggle-random-skin');
    state.text.set(root + '/random_switch/random_toggle/text_on', this.assets.texts.TID_SETTINGS_ON);
    state.text.set(root + '/random_switch/random_toggle/text_off', this.assets.texts.TID_SETTINGS_OFF);
    return this.scenes.popup.renderViewport(width, height, [{ name: root, x: 0, y: height }], state);
  }

  render() {
    if (this.disposed) return;
    const { height, scale } = viewport();
    if (this.list) this.scrollTop = this.list.scrollTop / this.paintScale;
    this.paintScale = scale;
    const rendered = this.choices.map(choice => ({ choice, ...this.card(choice) }));
    this.layout = layoutSkinSelector({ rows: rendered.map(({ choice, bounds }) => ({ skinName: choice.name,
      frame: this.frame(choice), owned: choice.owned, selected: choice.active, bounds })),
      viewport: { screenHeight: height, topInset: 0, bottomInset: 0, uiScale: scale }, scrollTop: this.scrollTop });
    const clip = this.layout.clipRect;
    this.host.style.setProperty('--ui-scale', String(scale));
    this.host.style.background = 'transparent';
    this.host.innerHTML = '<style>.native-skin-selector::backdrop{background:#0005}.native-skin-selector .native-skin-card:focus-visible{outline:2px solid white}.native-skin-selector-footer [data-action="toggle-random-skin"]{pointer-events:auto}</style>';
    const dismiss = document.createElement('div');
    dismiss.dataset.action = 'close'; dismiss.setAttribute('aria-label', 'Close skin selector');
    dismiss.style.cssText = 'position:absolute;inset:0'; this.host.append(dismiss);
    const list = document.createElement('div'); list.className = 'native-skin-selector-list';
    list.style.cssText = `position:absolute;left:${11 * scale}px;top:${clip.y * scale}px;width:${this.layout.cellSize.width * 2 * scale}px;height:${clip.height * scale}px;overflow:hidden auto;overscroll-behavior:contain;scrollbar-width:none;touch-action:pan-y`;
    const content = document.createElement('div');
    content.style.cssText = `position:relative;width:100%;height:${(this.layout.host.contentHeight - clip.y) * scale}px`;
    this.cards.clear();
    for (const [index, { choice, svg }] of rendered.entries()) {
      const item = this.layout.items[index], button = document.createElement('button');
      button.type = 'button'; button.className = 'native-skin-card'; button.dataset.selectorSkin = choice.name;
      button.dataset.owned = String(choice.owned); button.dataset.selected = String(choice.active);
      button.setAttribute('aria-label', decodeHeroSkinTitle(choice.tid ? this.assets.texts[choice.tid] ?? choice.name : choice.name));
      button.setAttribute('aria-pressed', String(choice.active));
      button.setAttribute('aria-disabled', String(!choice.canEquip));
      button.style.cssText = `all:unset;position:absolute;display:block;left:${item.cardRect.x * scale}px;top:${(item.cardRect.y - clip.y) * scale}px;width:${item.cardRect.width * scale}px;height:${item.cardRect.height * scale}px;cursor:${choice.canEquip ? 'pointer' : 'default'}`;
      button.innerHTML = svg; content.append(button); this.cards.set(choice.name, button);
    }
    list.append(content); this.host.append(list); this.list = list;
    list.scrollTop = this.layout.host.scrollTop * scale;
    const footer = document.createElement('div'); footer.className = 'native-skin-selector-footer';
    footer.style.cssText = 'position:absolute;inset:0;pointer-events:none'; footer.innerHTML = this.footer(); this.host.append(footer);
    const toggle = footer.querySelector<SVGGElement>('[data-action="toggle-random-skin"]');
    toggle?.setAttribute('role', 'switch'); toggle?.setAttribute('aria-label', 'Random Skin');
    toggle?.setAttribute('aria-checked', String(this.random.enabled()));
  }

  setChoices(choices: SelectorChoice[]) { this.choices = choices; this.render(); }
  portraitPhase(skinName: string, phase: string) {
    const card = this.cards.get(skinName); if (card) card.dataset.portraitPhase = phase;
  }

  async setPortrait(skinName: string, blob: Blob, sourceTitle?: string) {
    if (this.disposed) return;
    const href = URL.createObjectURL(blob), image = new Image(); image.src = href;
    try { await image.decode(); }
    catch (error) { URL.revokeObjectURL(href); throw error; }
    if (this.disposed) { URL.revokeObjectURL(href); return; }
    const old = this.portraits.get(skinName); this.portraits.set(skinName, href);
    if (sourceTitle) this.labels.set(skinName, sourceTitle);
    const choice = this.choices.find(row => row.name === skinName), button = this.cards.get(skinName);
    if (choice && button) button.innerHTML = this.card(choice).svg;
    if (old) URL.revokeObjectURL(old);
    this.portraitPhase(skinName, 'ready');
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.abort.abort();
    for (const href of this.portraits.values()) URL.revokeObjectURL(href);
    this.portraits.clear(); this.labels.clear(); this.cards.clear();
  }
}
