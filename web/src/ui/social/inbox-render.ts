import type { NativeState, NativeUI } from '../core/native';
import { nativeHeaderTransforms } from '../core/native-header-layout';

export const INBOX_SCENE = {
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  root: 'inbox_popup',
  exportId: 33347,
  roots: {
    inbox_popup: 33347, inbox_entry: 33360, inbox_entry_tall: 33356,
    inbox_friend_request_entry: 33352, inbox_friend_suggestion_entry: 32846,
    inbox_scid_friend_suggestion_entry: 32844,
  },
  title: 'inbox_popup/popup/title_txt',
  close: 'inbox_popup/popup/close_button',
  back: 'inbox_popup/popup/back_button',
  empty: 'inbox_popup/empty_txt',
  scroll: 'inbox_popup/scroll_area',
  tabs: ['inbox_popup/tab_0', 'inbox_popup/tab_1'],
} as const;

export function inboxUnavailableState(native: NativeUI, texts: Readonly<Record<string, string>>): NativeState {
  const scene = INBOX_SCENE;
  if (native.data.source.sourceSha256 !== scene.sourceSha256 || native.data.source.unresolved.length
    || native.data.exports[scene.root] !== scene.exportId) throw new Error('Inbox source identity changed');
  const nodes = new Set(native.describe(scene.root, 8).map(node => node.path));
  const required = [scene.title, scene.close, scene.back, scene.empty, scene.scroll,
    ...scene.tabs.flatMap(tab => [tab, `${tab}/bg/txt`, `${tab}/ticker`])];
  for (const path of required) if (!nodes.has(path)) throw new Error(`Inbox source binding is missing: ${path}`);
  const localized = (key: string) => {
    const value = texts[key];
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Inbox localization is missing: ${key}`);
    return value;
  };
  localized('TID_INBOX_TITLE');
  return {
    text: new Map([
      ...scene.tabs.map((tab, index): [string, string] => [`${tab}/bg/txt`, localized(`TID_INBOX_TAB_${index}`)]),
    ]),
    hidden: new Set([scene.empty, scene.scroll, scene.back, scene.close, scene.title,
      `${scene.root}/list_title_txt`, ...scene.tabs.map(tab => `${tab}/ticker`)]),
    actions: new Map(),
  };
}

export function renderUnavailableInbox(native: NativeUI, texts: Readonly<Record<string, string>>, width: number, height: number): string {
  if (![width, height].every(value => Number.isFinite(value) && value > 0)) throw new Error('Invalid Inbox viewport');
  return native.renderViewport(width, height, [{ name: INBOX_SCENE.root, x: width / 2, y: 0 }], inboxUnavailableState(native, texts));
}

export function inboxHeaderState(native: NativeUI, texts: Readonly<Record<string, string>>, width: number): NativeState {
  const root = 'screen_header';
  if (native.data.source.sourceSha256 !== INBOX_SCENE.sourceSha256 || native.data.exports[root] !== 32023) throw new Error('Inbox common header source changed');
  if (!texts.TID_INBOX_TITLE?.trim()) throw new Error('Inbox title is missing');
  return {
    hidden: new Set(['header_brawlers', 'tabs', 'fame_tier_ph', 'button_trophy_road', 'button_season_box', 'title_shop_txt', 'shop_txt'].map(name => `${root}/${name}`)),
    text: new Map([[`${root}/title_txt`, texts.TID_INBOX_TITLE], [`${root}/title2_txt`, '']]),
    actions: new Map([[`${root}/button_back`, 'close'], [`${root}/button_home`, 'lobby']]),
    transforms: nativeHeaderTransforms(native, root, width),
  };
}

export function renderInboxHeader(native: NativeUI, texts: Readonly<Record<string, string>>, width: number, height: number): string {
  return `<div class="inbox-header">${native.renderViewport(width, height, [{ name: 'screen_header', x: width / 2, y: 0 }], inboxHeaderState(native, texts, width))}</div>`;
}
