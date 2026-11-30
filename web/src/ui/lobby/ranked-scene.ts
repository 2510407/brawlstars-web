import { NativeUI, type NativeState } from '../core/native';
import { compileNativeLoop, type NativeLoop } from '../core/native-motion';
import type { NativeAssets } from '../shell/native-assets';
import { nativeHeaderTransforms } from '../core/native-header-layout';
import { formatHistoryTime } from '../profile/native-battlelog';
import { RANKED_LEAGUES, rankedDivision, rankedProgressFrame, type RankedSession } from '../../platform/ranked/ranked-track';

export const RANKED_ACTOR_FIELD = 'competitive_track_screen_hud_left/competitive_pass_button/skin/skin_details/hero_item/hero_area/hero_ph';

function bindLoops(native: NativeUI, root: string, state: NativeState) {
  state.loops ??= new Map();
  for (const node of native.describe(root, 24)) {
    const clip = native.data.clips[node.id];
    if (!clip || clip.frames.length < 2 || state.frames?.has(node.path) || state.hidden?.has(node.path)) continue;
    if (node.labels.length && !node.labels.includes('rank_loop_start')) continue;
    const loop: NativeLoop = node.labels.includes('rank_loop_start')
      ? { first: clip.labels.rank_loop_start, last: clip.labels.rank_loop_end, reconcileChildren: true }
      : { reconcileChildren: true };
    try { compileNativeLoop(native.data, node.id, loop); }
    catch { loop.bake = true; }
    state.loops.set(node.path, loop);
  }
}

export function rankedIcon(native: NativeUI, name: string, animated: boolean) {
  const state: NativeState = { frames: new Map(), hidden: new Set() };
  const clip = native.data.clips[native.data.exports[name]];
  state.frames!.set(name, clip.labels.rank_loop_start);
  if (animated) { state.frames!.delete(name); bindLoops(native, name, state); }
  return native.fragment(name, state);
}

export function rankedCard(native: NativeUI, assets: Pick<NativeAssets, 'state' | 'texts'>, page: number, session: RankedSession, animated: boolean, height: number) {
  const divisions = RANKED_LEAGUES[page], first = divisions[0], next = RANKED_LEAGUES[page + 1]?.[0];
  const root = divisions.length === 1 ? 'competitive_track_masters_item' : 'competitive_track_league_item';
  const state = { ...assets.state(native, root), fragments: new Map<string, string>(), colorTransforms: new Map() as NonNullable<NativeState['colorTransforms']> };
  state.hidden.add(`${root}/spacer`);
  state.hidden.add(`${root}/rank_lock`);
  state.hidden.add(`${root}/vignette`);
  state.frames.set(`${root}/league_title`, first.label);
  state.fragments.set(`${root}/league_icon`, rankedIcon(native, first.icon, animated));
  for (const node of native.describe(root, 20)) if (node.labels.includes(first.label)) state.frames.set(node.path, first.label);
  const progress = `${root}/progress_bar`;
  for (const [index, division] of divisions.entries()) {
    const rank = `${progress}/rank_${index + 1}`;
    const status = session.points < division.minimum ? 'past' : division.maximum !== null && session.points > division.maximum ? 'future' : 'active';
    state.frames.set(rank, status);
    state.hidden.add(rank);
    state.frames.set(`${rank}/rank`, division.label);
    if (division.textField) state.text.set(`${rank}/rank/${division.textField}`, assets.texts[division.textTid]);
    const milestone = `${progress}/milestone_${index + 1}_elo`;
    state.frames.set(milestone, status);
    state.colorTransforms.set(milestone, [255, 255, 255, 255, 0, 0, 0]);
    state.text.set(`${milestone}/label/txt`, String(division.minimum));
    state.frames.set(`${progress}/reward_${index + 1}`, session.points >= division.minimum ? 'claimed' : 'locked');
    const cosmetic = ['battle_card_icon', 'player_icon', 'pin_icon'][index];
    if (cosmetic && native.findPath(`${root}/${cosmetic}`) !== undefined) {
      state.frames.set(`${root}/${cosmetic}`, session.points >= division.minimum ? 'unlocked' : 'locked');
      state.frames.set(`${progress}/reward_${index + 1}`, 'locked');
      const progressClip = native.data.clips[native.findPath(progress)!];
      const slot = progressClip.names.indexOf(`reward_${index + 1}`);
      const entry = progressClip.frames[0].find(([child]) => child === slot);
      if (entry) {
        const matrix = [...native.data.matrices[entry[1]]] as [number, number, number, number, number, number];
        matrix[4] += 35;
        state.transforms.set(`${progress}/reward_${index + 1}`, matrix);
      }
    }
  }
  for (const [name, points] of [['current_progress', session.points], ['max_progress', session.highestPoints]] as const) {
    const path = `${progress}/${name}`, id = native.findPath(path);
    if (id !== undefined) state.frames.set(path, rankedProgressFrame(divisions, points, native.data.clips[id].frames.length));
  }
  state.text.set(`${progress}/current_progress/value/txt`, String(session.points));
  state.text.set(`${progress}/max_progress/value/txt`, String(session.highestPoints));
  if (rankedDivision(session.points).group !== first.group) state.hidden.add(`${progress}/current_progress/value`);
  if (next) {
    const nextId = native.findPath(`${progress}/rank_next`);
    if (nextId !== undefined && native.data.clips[nextId]?.labels[next.label] !== undefined) state.frames.set(`${progress}/rank_next`, next.label);
    state.text.set(`${progress}/milestone_next_elo/label/txt`, String(next.minimum));
    state.frames.set(`${progress}/reward_next`, session.points >= next.minimum ? 'claimed' : 'locked');
  }
  state.hidden.add(`${root}/global_rank`);
  if (divisions.length === 1) {
    if (session.points < first.minimum) state.hidden.add(progress);
    else {
      state.hidden.add(`${root}/league_title`); state.hidden.add(`${root}/description`);
      state.text.set(`${progress}/value/txt`, String(session.points));
    }
  }
  return native.render(1000, height, [{ name: root, x: 500, y: height / 2 }], state);
}

export function rankedBackground(native: NativeUI, page: number, width: number, height: number) {
  const name = RANKED_LEAGUES[page][0].background;
  const state: NativeState = { frames: new Map(), hidden: new Set() };
  bindLoops(native, name, state);
  return native.renderViewport(width, height, [{ name, x: width / 2, y: height / 2 }], state);
}

export function rankedHud(native: NativeUI, assets: Pick<NativeAssets, 'state' | 'texts'>, session: RankedSession, width: number, height: number) {
  const header = 'competitive_track_screen_header', center = 'competitive_track_screen_center';
  const left = 'competitive_track_screen_hud_left', right = 'competitive_track_screen_hud_right', bottom = 'competitive_track_screen_hud_bottom_right';
  const state = { ...assets.state(native, header), fragments: new Map<string, string>() };
  for (const root of [center, left, right, bottom]) {
    const other = assets.state(native, root);
    for (const path of other.hidden) state.hidden.add(path);
    for (const [path, value] of other.text) state.text.set(path, value);
  }
  const texts = assets.texts;
  state.transforms = nativeHeaderTransforms(native, header, width);
  state.transforms.set(`${header}/top_left`, [1, 0, 0, 1, -width / 2, 0]);
  const topRight = native.data.clips[native.data.exports[header]];
  const placement = topRight.frames[0].find(([slot]) => topRight.names[slot] === 'top_right')!;
  const matrix = [...native.data.matrices[placement[1]]] as [number, number, number, number, number, number];
  matrix[4] = Math.floor(matrix[4] - 512 + width / 2);
  state.transforms.set(`${header}/top_right`, matrix);
  state.text.set(`${header}/top_left/title_txt`, texts.TID_RANKED_TRACK_TITLE);
  state.text.set(`${header}/top_left/timer_txt`, texts.TID_RANKED_TRACK_PASS_ENDS.replace('<TIME>', formatHistoryTime(session.passRemainingSeconds, true, texts)));
  state.text.set(`${center}/quarter/quarter_txt`, texts.TID_RANKED_TRACK_MONTH_TITLE.replace('<MONTH>', String(session.month)));
  state.text.set(`${center}/quarter/timer_txt`, texts.TID_RANKED_TRACK_MONTH_ENDS.replace('<TIME>', formatHistoryTime(session.monthRemainingSeconds, true, texts)));
  state.frames.set(`${center}/quarter/progress_bar`, session.month - 1);
  state.hidden.add(`${center}/bg_ph`);
  state.hidden.add(`${center}/scroll_area`);
  state.hidden.add(`${header}/top_right/button_navi_esports`);
  const accountRank = rankedDivision(session.points);
  for (const [root, side] of [[left, 'left'], [right, 'right']] as const) {
    const button = `${root}/${side}_button`;
    state.actions.set(button, 'ranked-current');
    state.frames.set(`${button}/rank_icon`, accountRank.label);
    if (accountRank.textField) state.text.set(`${button}/rank_icon/${accountRank.textField}`, texts[accountRank.textTid]);
  }
  state.frames.set(left, 'ani_in_end');
  const pass = `${left}/competitive_pass_button`;
  const passBounds = `${pass}/bounds`;
  const passField = native.data.texts[native.findPath(passBounds)!];
  const { left: passLeft, top: passTop, right: passRight, bottom: passBottom } = passField;
  state.hidden.delete(passBounds);
  state.actions.set(passBounds, 'ranked-pass');
  state.fragments.set(passBounds, `<rect x="${passLeft}" y="${passTop}" width="${passRight - passLeft}" height="${passBottom - passTop}" fill="transparent"/>`);
  state.text.set(`${pass}/season_name_txt`, texts[`TID_COMPETITIVE_PASS_TITLE_SEASON_${session.season}`]);
  state.frames.set(`${pass}/season_background`, session.season - 1);
  state.text.set(`${pass}/see_rewards/TID_COMPETITIVE_PASS_TITLE`, texts.TID_COMPETITIVE_PASS_TITLE);
  state.text.set(`${pass}/tier_progress_bar/progress_txt`, `${session.passProgress}/${session.passRequired}`);
  state.text.set(`${pass}/tier_progress_bar/tier_number_txt`, String(session.passTier));
  const bar = `${pass}/tier_progress_bar/bar`, barId = native.findPath(bar)!;
  state.frames.set(bar, Math.min(native.data.clips[barId].frames.length - 1, Math.trunc(session.passProgress / session.passRequired * native.data.clips[barId].frames.length)));
  for (const name of ['icon_big_box', 'icon_random_reward']) state.hidden.add(`${pass}/tier_progress_bar/${name}`);
  state.frames.set(`${pass}/tier_progress_bar/tier_node`, 0);
  state.hidden.add(`${pass}/see_rewards/notification`);
  state.hidden.add(`${pass}/skin/skin_details/hero_item/hero_pet_area`);
  state.hidden.add(`${pass}/skin/skin_details/hero_item/hero_area/hero_rotate`);
  const fieldId = native.findPath(RANKED_ACTOR_FIELD)!;
  const field = native.data.texts[fieldId];
  state.fragments.set(RANKED_ACTOR_FIELD, `<foreignObject style="overflow:visible" x="${field.left}" y="${field.top}" width="${field.right - field.left}" height="${field.bottom - field.top}"><div xmlns="http://www.w3.org/1999/xhtml" data-ranked-pass-actor style="position:relative;width:100%;height:100%;overflow:visible;pointer-events:none"></div></foreignObject>`);
  for (const name of ['rank_boost_button', 'ranked_teamup_banned', 'rank_team_warning_container', 'next_season', 'waiting_for_results', 'locked_rank_warning_container']) state.hidden.add(`${bottom}/${name}`);
  state.hidden.add(`${bottom}/button_esports/esports_tooltip`);
  state.frames.set(bottom, 'play');
  state.frames.set(`${bottom}/play_button`, 'play');
  state.frames.set(`${bottom}/competitive_pass_points_button`, 'normal');
  state.actions.set(`${bottom}/play_button`, 'ranked-play');
  state.actions.set(`${bottom}/button_leaderboards`, 'ranked-leaderboards');
  state.actions.set(`${bottom}/button_brawl_tv`, 'ranked-brawltv');
  state.actions.set(`${bottom}/button_esports`, 'ranked-esports');
  state.actions.set(`${bottom}/competitive_pass_points_button`, 'ranked-points');
  state.actions.set(`${bottom}/esports_competitive_pass_points_button`, 'ranked-esports');
  state.text.set(`${bottom}/button_leaderboards/txt`, texts.TID_BUTTON_LEADERBOARDS);
  state.actions.set(`${header}/button_back`, 'close');
  state.actions.set(`${header}/button_home`, 'lobby');
  state.actions.set(`${header}/top_right/help_button`, 'ranked-help');
  return native.renderViewport(width, height, [
    { name: center, x: width / 2, y: height / 2 },
    { name: left, x: 0, y: height / 2 }, { name: right, x: width, y: height / 2 },
    { name: bottom, x: width, y: height }, { name: header, x: width / 2, y: 0 },
  ], state);
}
