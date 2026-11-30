import { escape } from '../core/icons';
import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { viewport } from '../shell/native-assets';
import { buffiesDisplayBounds } from '../progression/buffies-geometry';

export const LOBBY_FEED_BUILD = {
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  graph: { path: '/assets/native/lobby_routes/ui.json', sha256: 'fabc44c3d25abae8d55f3da9d0fcf023ffb33416130e795aad8036593a028ced' },
  roots: { popup_news: 31717, popup_news_tabs: 31722, esports_screen_area: 28255 },
  designHeight: 576,
} as const;
export type LobbyFeedState = { status: 'absent' } | { status: 'loading' } | { status: 'error' } | { status: 'content'; render: () => string };
export type NewsCategory = 'news' | 'community' | 'esports';
export type LobbyFeedRoute = 'news' | 'esports';
export interface NewsTab { category: NewsCategory; label: string }
export interface NativeLobbyFeedAssets {
  scenes: NativeUI; texts: Record<string, string>; backdrop: () => string;
  esportsHeader: () => string;
}
export interface NativeLobbyFeedOptions {
  route: LobbyFeedRoute; assets: NativeLobbyFeedAssets; feed?: LobbyFeedState; category?: NewsCategory;
  tabs?: readonly [NewsTab, NewsTab, NewsTab];
  onCategory?: (category: NewsCategory) => void;
  close: () => void;
}
export function validateLobbyFeedGraph(data: NativeData): NativeUI {
  if (data.source.sourceSha256 !== LOBBY_FEED_BUILD.sourceSha256 || data.source.unresolved.length) throw new Error('Lobby feed source identity is invalid');
  const native = new NativeUI(data);
  for (const [name, id] of Object.entries(LOBBY_FEED_BUILD.roots)) {
    if (data.exports[name] !== id) throw new Error(`Lobby feed export is invalid: ${name}`);
    const area = native.describe(name, 1).find(node => node.path === `${name}/scroll_area`);
    if (!area || !data.texts[area.id]) throw new Error(`Lobby feed scroll field is unresolved: ${name}`);
    const [l, t, r, b] = buffiesDisplayBounds(data, area.id);
    if (![l, t, r, b].every(Number.isFinite) || r <= l || b <= t) throw new Error(`Lobby feed scroll bounds are invalid: ${name}`);
  }
  for (const root of ['popup_news', 'popup_news_tabs']) {
    const paths = new Set(native.describe(root, 2).map(node => node.path));
    for (const leaf of ['bg', 'back_button', 'button_close']) if (!paths.has(`${root}/${leaf}`)) throw new Error(`Lobby feed control is missing: ${root}/${leaf}`);
    if (root === 'popup_news' && !paths.has(`${root}/title_txt`)) throw new Error('NEWS title is missing');
    if (root === 'popup_news_tabs') for (const tab of ['tab', 'tab_2', 'tab_3']) {
      if (!paths.has(`${root}/${tab}/txt`)) throw new Error(`NEWS tab text is missing: ${tab}`);
      const id = native.describe(root, 1).find(node => node.path === `${root}/${tab}`)!.id;
      for (const label of ['active', 'inactive']) if (data.clips[id].labels[label] === undefined) throw new Error(`NEWS tab state is missing: ${label}`);
    }
  }
  return native;
}
function localized(assets: NativeLobbyFeedAssets, key: string) {
  const value = assets.texts[key];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Lobby feed localization is missing: ${key}`);
  return value.replace(/\\+n/g, '\n');
}
export class NativeLobbyFeedView {
  private feed: LobbyFeedState;
  private category: NewsCategory;
  private disposed = false;
  private renderedCategory: NewsCategory | null = null;
  private readonly click = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    const action = event.target.closest('[data-action]')?.getAttribute('data-action');
    if (action === 'feed:close') { event.stopPropagation(); this.options.close(); }
    else if (action?.startsWith('feed:category:')) {
      const category = action.slice('feed:category:'.length) as NewsCategory;
      if (!this.options.tabs?.some(tab => tab.category === category)) return;
      event.stopPropagation(); this.category = category;
      this.feed = { status: 'absent' };
      this.render(); this.options.onCategory?.(category);
      this.host.querySelector<SVGElement>(`[data-action="${action}"]`)?.focus();
    }
  };
  constructor(private readonly host: HTMLElement, private readonly options: NativeLobbyFeedOptions) {
    validateLobbyFeedGraph(options.assets.scenes.data);
    if (options.tabs && (options.tabs.length !== 3 || new Set(options.tabs.map(tab => tab.category)).size !== 3 || options.tabs.some(tab => !['news', 'community', 'esports'].includes(tab.category) || !tab.label.trim()))) throw new Error('NEWS tab configuration is invalid');
    this.feed = options.feed ?? { status: 'absent' };
    this.category = options.category ?? options.tabs?.[0].category ?? 'news';
    host.addEventListener('click', this.click); this.render();
  }
  update(feed: LobbyFeedState, category = this.category) { if (this.disposed) return; this.feed = feed; this.category = category; this.render(); }
  resize() { this.render(); }
  render() {
    if (this.disposed) return;
    const { assets, route, tabs } = this.options, native = assets.scenes;
    const previousContent = this.renderedCategory === this.category ? this.host.querySelector<HTMLElement>('[data-feed-content]') : null;
    const scroll = previousContent ? { top: previousContent.scrollTop, left: previousContent.scrollLeft } : null;
    const { width, height } = viewport();
    const root = route === 'esports' ? 'esports_screen_area' : tabs ? 'popup_news_tabs' : 'popup_news';
    const state: NativeState = { hidden: new Set(), frames: new Map(), text: new Map(), actions: new Map(), fragments: new Map() };
    if (route === 'news') {
      state.actions!.set(`${root}/back_button`, 'feed:close'); state.actions!.set(`${root}/button_close`, 'feed:close');
      if (!tabs) state.text!.set(`${root}/title_txt`, localized(assets, 'TID_NEWS_TITLE'));
      else tabs.forEach((tab, index) => {
        const path = `${root}/${['tab', 'tab_2', 'tab_3'][index]}`;
        state.text!.set(`${path}/txt`, tab.label); state.actions!.set(path, `feed:category:${tab.category}`);
        state.frames!.set(path, tab.category === this.category ? 'active' : 'inactive'); state.hidden!.add(`${root}/notification_tab_${index + 1}`);
      });
    }
    const area = native.describe(root, 1).find(node => node.path === `${root}/scroll_area`)!;
    const [l, t, r, b] = buffiesDisplayBounds(native.data, area.id);
    let content = '';
    if (this.feed.status === 'content') content = this.feed.render();
    else if (this.feed.status === 'error') content = `<div role="alert" style="padding:24px;text-align:center;color:white"><h2>${escape(localized(assets, 'TID_FULLSCREEN_WEBVIEW_LOAD_ERROR_TITLE'))}</h2><p>${escape(localized(assets, 'TID_FULLSCREEN_WEBVIEW_LOAD_ERROR_DESC'))}</p></div>`;
    if (content) state.fragments!.set(`${root}/scroll_area`, `<foreignObject x="${l}" y="${t}" width="${r - l}" height="${b - t}" style="pointer-events:auto"><div xmlns="http://www.w3.org/1999/xhtml" data-feed-content style="width:100%;height:100%;overflow:auto;pointer-events:auto">${content}</div></foreignObject>`);
    const focus = this.host.contains(document.activeElement) ? (document.activeElement as Element).closest('[data-action]')?.getAttribute('data-action') : null;
    const scene = native.renderViewport(width, height, [{ name: root, x: width / 2, y: (height - LOBBY_FEED_BUILD.designHeight) / 2 }], state);
    this.host.innerHTML = `${assets.backdrop()}<div data-feed-route="${route}" data-feed-state="${this.feed.status}" aria-busy="${this.feed.status === 'loading'}" style="position:absolute;inset:0">${scene}</div>${route === 'esports' ? assets.esportsHeader() : ''}`;
    const nextContent = this.host.querySelector<HTMLElement>('[data-feed-content]');
    if (scroll && nextContent) { nextContent.scrollTop = scroll.top; nextContent.scrollLeft = scroll.left; }
    this.renderedCategory = this.category;
    if (focus) [...this.host.querySelectorAll<SVGElement>('[data-action]')].find(node => node.dataset.action === focus)?.focus();
  }
  dispose() { if (this.disposed) return; this.disposed = true; this.host.removeEventListener('click', this.click); }
}
