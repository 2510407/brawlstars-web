import type { NativeAssets } from '../shell/native-assets';
import { viewport } from '../shell/native-assets';
import { NativeUI } from '../core/native';
import { nativeHeader } from '../core/native-screens';
import { leaderboardRowState } from '../social/leaderboard-render';
import type { LeaderboardRow } from '../social/leaderboard-model';
import { RANKED_REFERENCE, rankedDivision } from '../../platform/ranked/ranked-track';
import snapshot from '../../platform/ranked/ranked-leaderboards.json';
import { buffiesDisplayBounds } from '../progression/buffies-geometry';

export interface RankedLeaderboardOptions {
  assets: NativeAssets;
  name: () => string;
  close: () => void;
  home: () => void;
}

export class NativeRankedLeaderboardsView {
  private readonly abort = new AbortController();
  private season: 'current' | 'previous' = 'current';
  private scope: 'global' | 'local' = 'global';
  private scrollTop = 0;

  constructor(private readonly host: HTMLElement, private readonly options: RankedLeaderboardOptions) {
    host.addEventListener('click', event => {
      const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (!action?.startsWith('ranked-board:')) return;
      event.stopPropagation(); event.preventDefault();
      const value = action.slice('ranked-board:'.length);
      if (value === 'close') { options.close(); return; }
      if (value === 'home') { options.home(); return; }
      if (value === 'current' || value === 'previous') this.season = value;
      else if (value === 'global' || value === 'local') this.scope = value;
      else return;
      this.scrollTop = 0; this.render();
      this.host.querySelector<SVGElement>(`[data-action="${action}"]`)?.focus({ preventScroll: true });
    }, { signal: this.abort.signal });
    host.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); options.close(); }
      if (event.key === 'Enter' || event.key === ' ') {
        const action = (event.target as Element).closest('[data-action^="ranked-board:"]');
        if (action) { event.preventDefault(); event.stopPropagation(); action.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
      }
    }, { signal: this.abort.signal });
    this.render();
  }

  get diagnostics() { return { selection: { listType: 4, season: this.season, scope: this.scope }, state: 'ready', rows: snapshot[this.season][this.scope].length }; }
  focus() { this.host.querySelector<SVGElement>('[data-action="close"]')?.focus({ preventScroll: true }); }
  resize() { this.render(); }
  dispose() { this.abort.abort(); }

  private row(native: NativeUI, name: string, points: number, ordinal: number, self: boolean, club: string) {
    const root = 'leaderboard_player_item';
    const row: LeaderboardRow = { kind: 'player', key: name, score: points, ordinal, self, totalPrestige: 0, player: { name, icon: 'player_icon_00' } };
    const state = leaderboardRowState(native, this.options.assets.texts, row);
    state.hidden!.add(`${root}/trophies`);
    state.hidden!.delete(`${root}/rank_icon`);
    state.frames!.set(`${root}/rank_icon`, rankedDivision(points).label);
    state.text!.set(`${root}/stat_txt_1`, String(points));
    const division = rankedDivision(points);
    if (division.textField) state.text!.set(`${root}/rank_icon/${division.textField}`, this.options.assets.texts[division.textTid]);
    for (const node of native.describe(root, 4)) if (node.path.endsWith('/clan_name_txt')) state.text!.set(node.path, club);
    const bounds = buffiesDisplayBounds(native.data, native.data.exports[root]);
    return { svg: native.render(bounds[2] - bounds[0], bounds[3] - bounds[1], [{ name: root, x: -bounds[0], y: -bounds[1] }], state), fragment: native.fragment(root, state), bounds, width: bounds[2] - bounds[0], height: bounds[3] - bounds[1] };
  }

  private render() {
    const { assets } = this.options, native = assets.rankedTrack!, rows = assets.leaderboards!;
    const root = 'ranked_leaderboards_popup', state = { ...assets.state(native, root), fragments: new Map<string, string>() }, { width, height, scale } = viewport();
    const clip = native.data.clips[native.data.exports[root]];
    const placement = (name: string) => {
      const index = clip.names.indexOf(name), entry = clip.frames[0].find(([slot]) => slot === index)!;
      return { id: clip.children[index], matrix: [...native.data.matrices[entry[1]]] as [number, number, number, number, number, number] };
    };
    const bindTab = (name: string, tid: string, value: string, active: boolean) => {
      const path = `${root}/${name}`;
      state.frames.set(path, active ? 0 : 1);
      state.text.set(`${path}/tab_txt/txt`, value || assets.texts[tid]);
      state.actions.set(path, `ranked-board:${name.replace('_season_tab', '').replace('_tab', '')}`);
    };
    bindTab('current_season_tab', 'TID_RANKED_LEADERBOARDS_POPUP_CURRENT_SEASON', '', this.season === 'current');
    bindTab('previous_season_tab', 'TID_RANKED_LEADERBOARDS_POPUP_PREVIOUS_SEASON', '', this.season === 'previous');
    bindTab('global_tab', 'TID_REGION_0', '', this.scope === 'global');
    bindTab('local_tab', 'TID_LEADERBOARD_LOCAL', assets.texts.TID_LEADERBOARD_LOCAL.replace('<COUNTRY>', 'FR'), this.scope === 'local');
    state.text.set(`${root}/info_txt`, assets.texts.TID_RANKED_LEADERBOARDS_POPUP_INFO);
    state.hidden.add(`${root}/list_container`);
    state.hidden.add(`${root}/player_position`);
    const list = placement('list_container'), field = native.data.texts[list.id];
    const box = { left: width / 2 + list.matrix[4] + field.left, top: list.matrix[5] + field.top, width: field.right - field.left, height: field.bottom - field.top + height - 576 };
    const background = placement('list_bg'), bounds = native.sourceBounds(background.id);
    background.matrix[3] += (height - 576) / (bounds[3] - bounds[1]);
    state.transforms.set(`${root}/list_bg`, background.matrix);
    const records = snapshot[this.season][this.scope];
    const rendered = records.map(([name, club, points], ordinal) => this.row(rows, String(name), Number(points), ordinal, false, String(club)));
    const first = rendered[0] ?? this.row(rows, this.options.name(), RANKED_REFERENCE.points, -1, true, '');
    const personal = this.row(rows, this.options.name(), RANKED_REFERENCE.points, -1, true, '');
    const pitch = Math.ceil(first.height);
    const listHeight = box.height;
    const personalPath = `${root}/player_position`, personalId = native.findPath(`${personalPath}/personal_score`)!;
    const personalField = native.data.texts[personalId];
    state.hidden.delete(personalPath);
    const personalMatrix = placement('player_position').matrix;
    personalMatrix[5] += height - 576;
    state.transforms.set(personalPath, personalMatrix);
    state.fragments.set(`${personalPath}/personal_score`, `<g transform="translate(${personalField.left + personal.width / 2} ${personalField.top + personal.height / 2})">${personal.fragment}</g>`);
    this.host.style.setProperty('--ui-scale', String(scale));
    this.host.innerHTML = assets.backdrop() + native.renderViewport(width, height, [{ name: root, x: width / 2, y: 0 }], state)
      + `<div data-ranked-board-scroll style="position:absolute;left:${box.left * scale}px;top:${box.top * scale}px;width:${box.width * scale}px;height:${listHeight * scale}px;overflow-y:auto;overflow-x:hidden;scrollbar-width:none"><div style="position:relative;height:${(5 + records.length * pitch) * scale}px">${rendered.map((row, index) => `<div class="leaderboards-row" style="position:absolute;left:${(Math.floor(row.width / 2) + row.bounds[0]) * scale}px;top:${(Math.floor(5 + index * pitch + row.height / 2) + row.bounds[1]) * scale}px;width:${row.width * scale}px;height:${row.height * scale}px">${row.svg}</div>`).join('')}</div></div>`
      + nativeHeader(assets, assets.texts.TID_RANKED_LEADERBOARDS_POPUP_TITLE);
    const scroller = this.host.querySelector<HTMLElement>('[data-ranked-board-scroll]')!;
    scroller.scrollTop = this.scrollTop;
    scroller.addEventListener('scroll', () => { this.scrollTop = scroller.scrollTop; }, { passive: true, signal: this.abort.signal });
  }
}
