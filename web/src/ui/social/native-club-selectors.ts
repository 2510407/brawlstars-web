import { NativeUI, type NativeState } from '../core/native';
import { type NativeAssets, viewport } from '../shell/native-assets';
import { nativeHeader } from '../core/native-screens';
import { escape } from '../core/icons';

export const CLUB_SELECTOR_SOURCE = {
  apk: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  data: 'd3ca5d23534e951dd32b689f48ba991755393aa071523f8047a834c63dfd6eff',
  badges: 60, countries: 254,
} as const;
const LAYOUT = { sourceHeight: 576, headerHeight: 94, badgeGap: 10, badgeRightInset: 15,
  countryColumns: 3, countryGap: 8 } as const;
type Rect = [number, number, number, number];
export type ClubSelectorKind = 'badge' | 'country';
export interface ClubSelectorData {
  apkSha256: string; sourceSha256: string;
  badges: { name: string; export: string; category: string }[];
  countries: { name: string; displayName: string }[];
}
export interface ClubSelectorAssets { native: NativeUI; data: ClubSelectorData }

export function clubLayoutBounds(native: NativeUI, id: number, stack = new Set<number>()): Rect {
  if (stack.has(id)) throw new Error('Club selector geometry is cyclic');
  const text = native.data.texts[id];
  if (text) return [text.left, text.top, text.right, text.bottom];
  const points = (native.data.shapes[id] ?? []).flatMap(command => command.vertices.map(v => [v[0], v[1]]));
  const clip = native.data.clips[id];
  const next = new Set(stack).add(id);
  for (const [child, matrix, color] of clip?.frames[0] ?? []) {
    if (native.data.colors[color]?.[3] === 0) continue;
    const m = native.data.matrices[matrix], object = clip.children[child];
    if (native.data.modifiers[object] !== undefined) continue;
    const b = clubLayoutBounds(native, object, next);
    if (!m?.every(Number.isFinite)) throw new Error('Club selector transform is invalid');
    for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) points.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  }
  if (!points.length || !points.every(p => p.every(Number.isFinite))) throw new Error('Club selector bounds are unresolved');
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}

export function validateClubSelectors(native: NativeUI, data: ClubSelectorData, source: string) {
  if (data?.apkSha256 !== CLUB_SELECTOR_SOURCE.apk || data.sourceSha256 !== source || native.data.source.sourceSha256 !== source) throw new Error('Club selector resources belong to a different APK build');
  if (!Array.isArray(data.badges) || data.badges.length !== CLUB_SELECTOR_SOURCE.badges || !Array.isArray(data.countries) || data.countries.length !== CLUB_SELECTOR_SOURCE.countries) throw new Error('Club selector catalogue is incomplete');
  const names = new Set<string>();
  for (const row of data.badges) {
    if (typeof row.name !== 'string' || names.has(row.name) || typeof row.category !== 'string' || !row.export || native.data.exports[row.export] === undefined) throw new Error('Club badge source binding is invalid');
    names.add(row.name); clubLayoutBounds(native, native.data.exports[row.export]);
  }
  names.clear();
  for (const row of data.countries) {
    if (typeof row.name !== 'string' || !row.name || names.has(row.name) || typeof row.displayName !== 'string' || !row.displayName) throw new Error('Club country source binding is invalid');
    names.add(row.name);
  }
  for (const root of ['clan_select_badge', 'clan_select_country']) {
    const field = native.describe(root, 1).find(e => e.path === root + '/scroll_area');
    if (!field || !native.data.texts[field.id]) throw new Error('Club selector viewport is missing');
    const bounds = clubLayoutBounds(native, field.id);
    if (bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) throw new Error('Club selector viewport is invalid');
    selectorField(native, root);
  }
  const country = native.data.clips[native.data.exports.country_item];
  if (!country || country.labels.active !== 0 || country.labels.inactive !== 1 || !native.describe('country_item', 1).some(e => e.path === 'country_item/Text')) throw new Error('Club country selected-state binding is invalid');
}

export function clubChoicePositions(kind: ClubSelectorKind, paneWidth: number, bounds: Rect, count: number, header = LAYOUT.headerHeight) {
  const w = bounds[2] - bounds[0], h = bounds[3] - bounds[1];
  if (![paneWidth, ...bounds, count, header].every(Number.isFinite) || w <= 0 || h <= 0 || paneWidth <= 0 || !Number.isInteger(count) || count < 1) throw new Error('Club selector layout snapshot is invalid');
  const columns = kind === 'badge' ? Math.trunc(paneWidth / (w + LAYOUT.badgeGap)) : LAYOUT.countryColumns;
  if (columns < 1) throw new Error('Club selector viewport cannot contain a source cell');
  return Array.from({ length: count }, (_, i) => kind === 'badge'
    ? { x: paneWidth - LAYOUT.badgeRightInset + w * .5 + (i % columns - columns) * (w + LAYOUT.badgeGap), y: h * .5 + LAYOUT.badgeGap + Math.trunc(i / columns) * (h + LAYOUT.badgeGap) }
    : { x: paneWidth * .5 + (w + LAYOUT.countryGap) * (-1 + i % columns), y: header + (h + LAYOUT.countryGap) * .5 + Math.trunc(i / columns) * (h + LAYOUT.countryGap) });
}

function selectorField(native: NativeUI, root: string) {
  const clip = native.data.clips[native.data.exports[root]], index = clip.names.indexOf('scroll_area');
  const element = clip.frames[0].find(e => e[0] === index);
  if (!element) throw new Error('Club selector field placement is missing');
  const rect = native.data.texts[clip.children[index]], m = native.data.matrices[element[1]];
  if (!rect || !m || m[0] !== 1 || m[1] !== 0 || m[2] !== 0 || m[3] !== 1) throw new Error('Club selector field basis is unsupported');
  return { x: m[4] + rect.left, y: m[5] + rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top };
}

export class ClubSelectorView {
  private readonly abort = new AbortController();
  private scroll = 0;
  private lastScale = viewport().scale;
  constructor(private readonly root: HTMLElement, private readonly assets: NativeAssets, readonly kind: ClubSelectorKind,
    private readonly selected: string | null, private readonly choose: (value: string) => void, private readonly cancel: () => void, private readonly sound: () => void) {
    root.addEventListener('click', event => {
      const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (action === 'club-selector-back') { event.preventDefault(); event.stopPropagation(); this.sound(); this.cancel(); }
      else if (action?.startsWith('club-choice:')) {
        event.preventDefault(); event.stopPropagation(); this.sound();
        const value = action.slice('club-choice:'.length), data = this.assets.clubSelectors!.data;
        const rows = this.kind === 'badge' ? data.badges : data.countries;
        if (!rows.some(row => row.name === value)) throw new Error('Club choice does not belong to the source catalogue');
        this.choose(value);
      }
    }, { signal: this.abort.signal });
    root.addEventListener('scroll', event => {
      const area = event.target as HTMLElement;
      if (area.classList?.contains('native-club-selector-scroll')) this.scroll = area.scrollTop / this.lastScale;
    }, { capture: true, signal: this.abort.signal });
    this.render();
  }
  render() {
    const loaded = this.assets.clubSelectors;
    if (!loaded) throw new Error('Club selector assets have not loaded');
    const { native, data } = loaded, { width, height, scale } = viewport();
    const focus = (document.activeElement as HTMLElement)?.closest<HTMLElement>('[data-choice]')?.dataset.choice;
    const root = this.kind === 'badge' ? 'clan_select_badge' : 'clan_select_country';
    const field = selectorField(native, root), rows = this.kind === 'badge' ? data.badges : data.countries;
    const bounds = clubLayoutBounds(native, native.data.exports[this.kind === 'badge' ? data.badges[0].export : 'country_item']);
    const positions = clubChoicePositions(this.kind, field.width, bounds, rows.length);
    const state = this.assets.state(native, root); state.hidden.add(root + '/scroll_area');
    if (this.kind === 'badge') {
      const c = native.data.clips[native.data.exports[root]], child = c.names.indexOf('list_bg');
      const e = c.frames[0].find(e => e[0] === child)!;
      const m = [...native.data.matrices[e[1]]] as [number, number, number, number, number, number];
      const b = native.sourceBounds(c.children[child]), sourceHeight = (b[3] - b[1]) * Math.abs(m[3]);
      m[3] *= (sourceHeight + height - LAYOUT.sourceHeight) / sourceHeight;
      state.transforms.set(root + '/list_bg', m);
    }
    const choices = rows.map((row, index) => {
      const name = this.kind === 'badge' ? (row as ClubSelectorData['badges'][number]).export : 'country_item';
      const itemState: NativeState = this.assets.state(native, name);
      const label = this.kind === 'country' ? `${(row as ClubSelectorData['countries'][number]).displayName} (${row.name})` : row.name;
      if (this.kind === 'country') { itemState.text!.set('country_item/Text', label); itemState.frames!.set('country_item', row.name === this.selected ? 'active' : 'inactive'); }
      const p = positions[index], w = bounds[2] - bounds[0], h = bounds[3] - bounds[1];
      return `<button class="native-club-choice" data-action="club-choice:${escape(row.name)}" data-choice="${escape(row.name)}" aria-label="${escape(label)}" aria-pressed="${row.name === this.selected}" style="left:${(p.x + bounds[0]) * scale}px;top:${(p.y + bounds[1]) * scale}px;width:${w * scale}px;height:${h * scale}px">${native.render(w, h, [{ name, x: -bounds[0], y: -bounds[1] }], itemState)}</button>`;
    }).join('');
    const maxY = Math.max(...positions.map(p => p.y + bounds[3])) + (this.kind === 'badge' ? LAYOUT.badgeGap : LAYOUT.countryGap);
    const title = this.assets.texts[this.kind === 'badge' ? 'TID_SELECT_BADGE' : 'TID_LOCATION_TITLE'];
    if (!title) throw new Error('Club selector title is missing');
    const paneTop = Math.max(field.y, LAYOUT.headerHeight), clipped = paneTop - field.y;
    this.root.innerHTML = this.assets.backdrop() + native.renderViewport(width, height, [{ name: root, x: width / 2, y: 0 }], state)
      + `<div class="native-club-selector-scroll" role="group" aria-label="${escape(title)}" tabindex="0" style="left:${(width / 2 + field.x) * scale}px;top:${paneTop * scale}px;width:${field.width * scale}px;height:${(field.height + height - LAYOUT.sourceHeight - clipped) * scale}px"><div style="position:relative;height:${(maxY - clipped) * scale}px"><div style="position:absolute;inset:0;transform:translateY(${-clipped * scale}px)">${choices}</div></div></div>` + nativeHeader(this.assets, title);
    this.root.querySelector('[data-native-path="screen_header/button_back"]')?.setAttribute('data-action', 'club-selector-back');
    const pane = this.root.querySelector<HTMLElement>('.native-club-selector-scroll')!;
    this.lastScale = scale; pane.scrollTop = this.scroll * scale;
    if (focus) [...this.root.querySelectorAll<HTMLElement>('[data-choice]')].find(e => e.dataset.choice === focus)?.focus({ preventScroll: true });
  }
  focus() {
    (this.selected ? [...this.root.querySelectorAll<HTMLElement>('[data-choice]')].find(e => e.dataset.choice === this.selected) : null)?.focus({ preventScroll: true });
    if (!this.root.contains(document.activeElement)) this.root.querySelector<HTMLElement>('.native-club-selector-scroll')?.focus({ preventScroll: true });
  }
  dispose() { this.abort.abort(); this.root.remove(); }
}
