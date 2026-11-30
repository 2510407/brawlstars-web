import type { BattlelogData } from '../profile/native-battlelog';
import { renderLeaderboardHeroes } from './leaderboard-heroes';
import type { BrawlerData } from '../../game/core/types';
import { NativeUI } from '../core/native';
import { viewport } from '../shell/native-assets';
import { escape } from '../core/icons';
import { buffiesDisplayBounds } from '../progression/buffies-geometry';
import { leaderboardHeaderState, LEADERBOARD_HEADER } from './leaderboard-header';
import { leaderboardBodyState, leaderboardHeroViewport, leaderboardNode, leaderboardRowState, leaderboardViewport, LEADERBOARD_SCENE } from './leaderboard-render';
import { LeaderboardAcquisition } from './leaderboard-acquisition';
import { changeLeaderboardGroup, changeLeaderboardTab, validateLeaderboardRequest, type LeaderboardGroup, type LeaderboardProvider, type LeaderboardRow, type LeaderboardSelection } from './leaderboard-model';
import { createLocalLeaderboardProvider, LOCAL_LEADERBOARD_CONTEXT, readLocalLeaderboardProfile } from '../../platform/social/local-leaderboard';

const MESSAGES = { unavailable: 'Rankings are unavailable.', loading: 'LOADING', failed: 'Could not load rankings.', retry: 'RETRY' } as const;
const STYLE = `<style>
.leaderboards-root{position:absolute;inset:0;color:#fff}
.leaderboards-source{position:absolute;inset:0;pointer-events:none}
.leaderboards-source [data-action]{pointer-events:auto;cursor:pointer}
.leaderboards-source>svg{overflow:visible}
.leaderboards-header{z-index:3}
.leaderboards-scroll{position:absolute;overflow-y:auto;overflow-x:hidden;z-index:2}
.leaderboards-rows{position:relative;min-height:100%}
.leaderboards-row{position:absolute;pointer-events:none}
.leaderboards-row>svg{position:relative;inset:auto;display:block;width:100%;height:100%;overflow:visible}
.leaderboards-status{position:absolute;inset:30% 15%;z-index:2;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;pointer-events:none;text-align:center;font-size:calc(20px * var(--ui-scale));text-shadow:0 2px #000}
.leaderboards-status button{pointer-events:auto}
</style>`;

export interface NativeLeaderboardsOptions {
  native: NativeUI;
  texts: Record<string, string>;
  backdrop: () => string;
  hero: string | null;
  heroes?: { native: NativeUI; roster: readonly BrawlerData[]; portraits: BattlelogData['portraits'] };
  context?: { region: number; country: string; scope: 'region' | 'country' };
  provider?: LeaderboardProvider;
  icon?: (key: string, row: LeaderboardRow) => string | undefined;
  close: () => void;
  home: () => void;
  onError?: (error: Error) => void;
}

export class NativeLeaderboardsView {
  private selection: LeaderboardSelection = { group: 'prestige', listType: 1, hero: null };
  private context: NativeLeaderboardsOptions['context'];
  private acquisition: LeaderboardAcquisition;
  private disposed = false;
  private scrollTop = 0;
  private heroesScrollTop = 0;
  private selectedHero: string | null;
  private rendering = false;
  private presentationError: Error | null = null;
  private readonly click = (event: Event) => this.onClick(event);
  private readonly key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.options.close(); }
    else if (event.key === 'Enter' || event.key === ' ') {
      const action = event.target instanceof Element && event.target.closest('[data-action]');
      if (action) { event.preventDefault(); event.stopPropagation(); action.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    }
  };

  constructor(private readonly host: HTMLElement, private readonly options: NativeLeaderboardsOptions) {
    this.selectedHero = options.heroes?.roster[0]?.character.Name ?? options.hero;
    if (options.native.data.source.sourceSha256 !== LEADERBOARD_HEADER.sourceSha256) throw new Error('Leaderboard source identity changed');
    for (const root of [LEADERBOARD_HEADER.root, LEADERBOARD_SCENE.body, LEADERBOARD_SCENE.player, LEADERBOARD_SCENE.club]) {
      if (options.native.data.exports[root] === undefined) throw new Error(`Leaderboard scene is missing: ${root}`);
    }
    this.context = options.context ? { ...options.context } : { ...LOCAL_LEADERBOARD_CONTEXT };
    if (this.context) validateLeaderboardRequest({ ...this.selection, ...this.context });
    const provider = options.provider ?? createLocalLeaderboardProvider(readLocalLeaderboardProfile);
    this.acquisition = new LeaderboardAcquisition(provider, state => {
      if (state.kind === 'failed') this.options.onError?.(state.error);
      this.render();
    });
    this.host.addEventListener('click', this.click);
    this.host.addEventListener('keydown', this.key);
    try { this.render(); void this.load(); }
    catch (error) { this.dispose(); throw error; }
  }

  get diagnostics() { return { selection: { ...this.selection }, state: this.presentationError ? 'failed' : this.acquisition.state.kind, rows: !this.presentationError && this.acquisition.state.kind === 'ready' ? this.acquisition.state.snapshot.rows.length : 0 }; }

  focus() { this.host.querySelector<HTMLElement>('[data-action="leaderboards:back"]')?.focus({ preventScroll: true }); }
  resize() { this.render(); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.acquisition.dispose();
    this.host.removeEventListener('click', this.click);
    this.host.removeEventListener('keydown', this.key);
  }

  private async load() {
    if (!this.context) { this.render(); return; }
    await this.acquisition.load({ ...this.selection, ...this.context });
  }

  private onClick(event: Event) {
    if (!(event.target instanceof Element)) return;
    const action = event.target.closest('[data-action]')?.getAttribute('data-action');
    if (!action?.startsWith('leaderboards:')) return;
    event.preventDefault(); event.stopPropagation();
    const kind = action.slice('leaderboards:'.length);
    if (kind === 'back') { this.options.close(); return; }
    if (kind === 'home') { this.options.home(); return; }
    if (kind === 'retry') { void this.load(); return; }
    if (kind.startsWith('group:')) {
      const group = kind.slice(6) as LeaderboardGroup;
      if (group !== 'prestige' && group !== 'legacy') return;
      this.selection = changeLeaderboardGroup(this.selection, group);
    } else if (kind.startsWith('tab:')) {
      const tab = kind.slice(4);
      if (tab !== 'heroes' && tab !== 'clubs' && tab !== 'total') return;
      if (tab === 'heroes' && !this.selectedHero) return;
      this.selection = changeLeaderboardTab(this.selection, tab, this.selectedHero ?? undefined);
    } else if (kind.startsWith('hero:')) {
      const hero = kind.slice(5);
      if (!this.options.heroes?.roster.some(row => row.character.Name === hero)) return;
      this.selectedHero = hero;
      this.selection = changeLeaderboardTab(this.selection, 'heroes', hero);
    } else if (kind.startsWith('scope:')) {
      const scope = kind.slice(6);
      if (!this.context || scope !== 'region' && scope !== 'country') return;
      this.context = { ...this.context, scope };
    } else return;
    this.scrollTop = 0;
    const scroll = this.host.querySelector<HTMLElement>('.leaderboards-scroll');
    if (scroll) scroll.scrollTop = 0;
    this.acquisition.cancel();
    this.render(); void this.load();
    [...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.getAttribute('data-action') === action)?.focus({ preventScroll: true });
  }

  render() {
    if (this.disposed || this.rendering) return;
    this.rendering = true;
    const active = this.host.ownerDocument.activeElement as HTMLElement | null;
    const action = this.host.contains(active) ? active?.getAttribute('data-action') : null;
    const scroll = this.host.querySelector<HTMLElement>('.leaderboards-scroll');
    if (scroll) this.scrollTop = scroll.scrollTop;
    const heroesScroll = this.host.querySelector<HTMLElement>('.leaderboards-heroes');
    if (heroesScroll) this.heroesScrollTop = heroesScroll.scrollTop;
    try {
      const { native, texts } = this.options, view = viewport(), acquisition = this.acquisition.state;
      const region = leaderboardViewport(native, view.width, view.height);
      const bodyState = leaderboardBodyState(native, texts, this.selection, view.height, this.context);
      const headerState = leaderboardHeaderState(native, texts, view.width, this.selection.group);
      let heroes = '';
      if ((this.selection.listType === 0 || this.selection.listType === 5) && this.options.heroes && this.selectedHero) {
        const heroView = leaderboardHeroViewport(native, view.width, view.height);
        const { left, top } = heroView;
        const grid = renderLeaderboardHeroes(this.options.heroes.native, this.options.heroes.roster, this.options.heroes.portraits, this.selectedHero, heroView.width, view.scale);
        heroes = `<div class="leaderboards-heroes" style="position:absolute;overflow:auto;scrollbar-width:none;z-index:2;left:${left * view.scale}px;top:${top * view.scale}px;width:${heroView.width * view.scale}px;height:${(view.height - top) * view.scale}px"><div style="position:relative;height:${grid.height}px">${grid.cards}</div></div>`;
      }
      let rowHtml = '', extent = 0;
      if (acquisition.kind === 'ready') {
        let rowTop: number = LEADERBOARD_SCENE.rowTop;
        let stride: number | null = null;
        for (const row of acquisition.snapshot.rows) {
          const root = row.kind === 'club' ? LEADERBOARD_SCENE.club : LEADERBOARD_SCENE.player;
          const bounds = buffiesDisplayBounds(native.data, native.data.exports[root]);
          const width = bounds[2] - bounds[0], height = bounds[3] - bounds[1];
          if (width <= 0 || height <= 0) throw new Error('Leaderboard row geometry is unresolved');
          if (stride === null) stride = Math.ceil(height);
          const x = Math.floor(Math.fround(width * 0.5)), y = Math.floor(Math.fround(rowTop + Math.fround(height * 0.5)));
          const svg = native.render(width, height, [{ name: root, x: -bounds[0], y: -bounds[1] }], leaderboardRowState(native, texts, row, { icon: this.options.icon }));
          rowHtml += `<div class="leaderboards-row" data-row-key="${escape(row.key)}" style="left:${(x + bounds[0]) * view.scale}px;top:${(y + bounds[1]) * view.scale}px;width:${width * view.scale}px;height:${height * view.scale}px">${svg}</div>`;
          extent = Math.max(extent, y + bounds[3]); rowTop = Math.fround(rowTop + stride);
        }
        const personal = acquisition.snapshot.personal;
        if (personal) {
          const root = personal.kind === 'club' ? LEADERBOARD_SCENE.club : LEADERBOARD_SCENE.player;
          const anchor = leaderboardNode(native, LEADERBOARD_SCENE.body, 'personal_score')!;
          const field = native.data.texts[anchor.id];
          if (!field) throw new Error('Leaderboard personal slot is unresolved');
          const bounds = buffiesDisplayBounds(native.data, native.data.exports[root]);
          const fragment = native.fragment(root, leaderboardRowState(native, texts, personal, { icon: this.options.icon }));
          (bodyState.fragments ??= new Map()).set(anchor.path, `<g transform="translate(${field.left + (bounds[2] - bounds[0]) / 2} ${field.top + (field.bottom - field.top) / 2})">${fragment}</g>`);
          const container = leaderboardNode(native, LEADERBOARD_SCENE.body, 'player_position')!;
          bodyState.hidden!.delete(container.path);
          const rootClip = native.data.clips[native.data.exports[LEADERBOARD_SCENE.body]], slot = rootClip.names.indexOf('player_position');
          const placement = rootClip.frames[0].find(entry => entry[0] === slot);
          if (!placement) throw new Error('Leaderboard personal placement is unresolved');
          const matrix = [...native.data.matrices[placement[1]]] as typeof native.data.matrices[number];
          matrix[5] = Math.fround(matrix[5] + Math.fround(view.height - LEADERBOARD_SCENE.designHeight));
          bodyState.transforms!.set(container.path, matrix);
        }
      }
      const body = native.renderViewport(view.width, view.height, [{ name: LEADERBOARD_SCENE.body, x: view.width / 2, y: 0 }], bodyState);
      const header = native.renderViewport(view.width, view.height, [{ name: LEADERBOARD_HEADER.root, x: view.width / 2, y: 0 }], headerState);
      const message = acquisition.kind === 'ready' ? '' : acquisition.kind === 'loading' ? MESSAGES.loading : acquisition.kind === 'failed' ? MESSAGES.failed : MESSAGES.unavailable;
      this.host.style.setProperty('--ui-scale', String(view.scale));
      this.host.dataset.leaderboardState = acquisition.kind;
      this.host.innerHTML = `${STYLE}${this.options.backdrop()}<section class="leaderboards-root"><div class="leaderboards-source">${body}</div><div class="leaderboards-scroll" style="left:${region.left * view.scale}px;top:${region.top * view.scale}px;width:${region.width * view.scale}px;height:${region.height * view.scale}px"><div class="leaderboards-rows" style="height:${extent * view.scale}px">${rowHtml}</div></div>${heroes}<div class="leaderboards-source leaderboards-header">${header}</div>${message ? `<div class="leaderboards-status" role="status"><span>${escape(message)}</span>${acquisition.kind === 'failed' ? `<button class="blue-button" data-action="leaderboards:retry">${MESSAGES.retry}</button>` : ''}</div>` : ''}</section>`;
      const replacement = this.host.querySelector<HTMLElement>('.leaderboards-scroll');
      if (replacement) replacement.scrollTop = this.scrollTop;
      const nextHeroes = this.host.querySelector<HTMLElement>('.leaderboards-heroes');
      if (nextHeroes) nextHeroes.scrollTop = this.heroesScrollTop;
      if (action) [...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.getAttribute('data-action') === action)?.focus({ preventScroll: true });
      this.presentationError = null;
    } catch (error) {
      this.presentationError = error instanceof Error ? error : new Error(String(error));
      this.host.dataset.leaderboardState = 'failed';
      this.host.innerHTML = `${STYLE}${this.options.backdrop()}<section class="leaderboards-root"><div class="leaderboards-status" role="alert"><span>${MESSAGES.failed}</span><button class="blue-button" data-action="leaderboards:retry">${MESSAGES.retry}</button><button class="blue-button" data-action="leaderboards:back">BACK</button></div></section>`;
      this.options.onError?.(this.presentationError);
    } finally { this.rendering = false; }
  }
}
