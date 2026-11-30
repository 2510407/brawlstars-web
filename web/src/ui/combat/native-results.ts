import type { Fighter, MatchResult } from '../../game/core/types';
import type { ProfileStore } from '../../platform/profile/profile';
import { NativeAssets, viewport } from '../shell/native-assets';
import type { NativeLayer, NativeState } from '../core/native';
import type { PresentationContext } from '../../render/actors/presentation';

export type ResultStage = 'team' | 'player';
export interface ResultActorSlot { id: string; isLocalPlayer?: boolean; x: number; y: number; width: number; height: number; context: PresentationContext; animation: 'win' | 'lose' | 'idle' }
export interface ResultMember { key: string; fighter: Fighter }
const CENTER = 'battle_end_center';
const BRAWLERS = `${CENTER}/brawler_containers_ph`;
const CARDS = `${CENTER}/info_cards_ph`;
const CARD_HIDDEN = new Set(['mvp_container', 'rank_score_container', 'pro_league_container', 'player_title', 'player_title_prestige', 'kudos_button', 'brawler_hit_area', 'badge_ph', 'add_icon', 'tagteam_trophy_counter_anim', 'tagteam_mastery_counter_anim', 'report_player_button', 'stat_achievement']);
const BRAWLER_HIDDEN = new Set(['button_skin_selector', 'player_score_contest_ph', 'image_ph']);

export function resultMembers(fighters: Fighter[], player: Fighter, solo: boolean): ResultMember[] {
  if (solo) return [{ key: 'member_3', fighter: player }];
  const allies = fighters.filter(f => f.team === player.team && f.id !== player.id);
  return [
    ...allies.map((fighter, index) => ({ key: `member_${index + 1}`, fighter })),
    { key: 'member_3', fighter: player },
    ...fighters.filter(f => f.team !== player.team).map((fighter, index) => ({ key: `enemy_${index + 1}`, fighter }))
  ];
}

export function nativeResults(assets: NativeAssets, store: ProfileStore, result: MatchResult, fighters: Fighter[], stage: ResultStage, stats = false) {
  const native = assets.results;
  if (!native) throw new Error('Native result interface has not been loaded');
  const player = fighters[0];
  const solo = result.mode === 'Showdown';
  const outcome = result.team === -1 && !solo ? 'draw' : result.victory ? 'victory' : 'defeat';
  const variant = `${solo ? 'solo_' : ''}${outcome}`;
  const modelSymbol = `brawler_containers_${variant}`, cardSymbol = `player_info_cards_${variant}`;
  const { width, height } = viewport();
  const state: NativeState = {
    ...assets.state(native, CENTER), symbols: new Map([[BRAWLERS, modelSymbol], [CARDS, cardSymbol]])
  };
  const hidden = state.hidden!, frames = state.frames!, text = state.text!, actions = state.actions!;
  const ranked = result.ranked;
  const members = resultMembers(fighters, player, solo);
  for (const entry of native.describe(CENTER, 1)) {
    const leaf = entry.path.split('/').at(-1)!;
    if (leaf.startsWith('containers_') || leaf.startsWith('info_cards_') && leaf !== 'info_cards_ph' || ['hero_levelup', 'upgrade_emitter', 'player_header'].includes(leaf)) hidden.add(entry.path);
  }
  frames.set(BRAWLERS, stage); frames.set(CARDS, stage);
  for (const entry of native.describe(modelSymbol, 8)) {
    const path = entry.path.replace(modelSymbol, BRAWLERS), leaf = path.split('/').at(-1)!;
    if (BRAWLER_HIDDEN.has(leaf) || stage === 'player' && path.split('/').length > 2 && path.split('/')[2] !== 'member_3') hidden.add(path);
    if (leaf === 'hero_size') text.set(path, '');
  }
  for (const entry of native.describe(cardSymbol, 12)) {
    const path = entry.path.replace(cardSymbol, CARDS), parts = path.split('/'), leaf = parts.at(-1)!;
    if (CARD_HIDDEN.has(leaf) || leaf.startsWith('tagteam_')) hidden.add(path);
    if ((!ranked && parts.includes('score_container')) || (stats ? leaf === 'score_container' : ['stat_kills', 'stat_deaths', 'stat_extra'].includes(leaf))) hidden.add(path);
    const member = members.find(m => m.key === parts[2]);
    if (!member) continue;
    const fighter = member.fighter;
    if (leaf === 'bg_red' && fighter.team === player.team || leaf === 'bg_blue' && fighter.team !== player.team) hidden.add(path);
    if (leaf === 'player_name') text.set(path, fighter.name);
    if (leaf === 'level' && parts.includes('score_container')) text.set(path, '1');
    if (leaf === 'progress_txt' && parts.includes('score_container')) text.set(path, String(store.value.trophies[fighter.brawler.id] ?? 0));
    if (leaf === 'amount_txt') {
      if (parts.includes('stat_kills')) text.set(path, String(fighter.kills));
      if (parts.includes('stat_deaths')) text.set(path, String(fighter.deaths));
      if (parts.includes('stat_extra')) text.set(path, String(Math.round(fighter.damageDealt)));
    }
  }
  const titleRoot = 'battle_end_top_left/result_container';
  for (const entry of native.describe('battle_end_top_left', 1)) if (entry.path !== 'battle_end_top_left' && entry.path !== titleRoot) hidden.add(entry.path);
  const titleClip = native.data.clips[native.describe('battle_end_top_left', 1).find(entry => entry.path === titleRoot)!.id];
  frames.set(titleRoot, titleClip.labels.underdog_appear - 1);
  frames.set(`${titleRoot}/result_bg`, outcome); frames.set(`${titleRoot}/result`, outcome);
  hidden.add(`${titleRoot}/underdog`); hidden.add(`${titleRoot}/winstreak`);
  const heading = solo ? assets.texts[result.rank === 1 ? 'TID_BATTLE_END_DEATHMATCH_VICTORY' : 'TID_BATTLE_END_DEATHMATCH_DEFEAT'].replace('<RANK>', String(result.rank)) : assets.texts[`TID_BATTLE_END_TITLE_${outcome.toUpperCase()}`];
  for (const label of ['victory_txt', 'defeat_txt', 'draw_txt']) text.set(`${titleRoot}/result/${label}`, heading ?? '');
  if (ranked) text.set(`${titleRoot}/result/progress_txt`, `${result.trophyChange >= 0 ? '+' : ''}${result.trophyChange}`);
  else hidden.add(`${titleRoot}/result/progress_txt`);
  for (const entry of native.describe('battle_end_player_top_left', 1)) if (!entry.path.endsWith('/rank_trophies') && entry.path.includes('/')) hidden.add(entry.path);
  const rank = 'battle_end_player_top_left/rank_trophies';
  if (ranked) text.set(`${rank}/progress_txt`, String(store.value.trophies[player.brawler.id] ?? 0));
  else hidden.add(rank);
  hidden.add(`${rank}/rank_icon`); hidden.add(`${rank}/progress_bar`);
  const buttons = 'battle_end_bottom_right';
  for (const entry of native.describe(buttons, 1)) if (entry.path.includes('/') && !['play_again_button', 'ok_button'].includes(entry.path.split('/').at(-1)!)) hidden.add(entry.path);
  hidden.add(`${buttons}/play_again_button/button_waiting`);
  hidden.add(`${buttons}/play_again_button/status_txt`); hidden.add(`${buttons}/play_again_button/timer_txt`);
  actions.set(`${buttons}/play_again_button/button_playagain`, 'play');
  actions.set(`${buttons}/ok_button`, stage === 'team' ? 'result-proceed' : 'lobby');
  text.set(`${buttons}/play_again_button/button_playagain/txt`, assets.texts.TID_BATTLE_END_PLAY_AGAIN);
  text.set(`${buttons}/ok_button/txt`, stage === 'team' ? assets.texts.TID_BATTLE_END_PROCEED : assets.texts.TID_BATTLE_END_RETURN_HOME);
  const topRight = 'battle_end_player_top_right';
  hidden.add(`${topRight}/report_player_button`); hidden.add(`${topRight}/share_replay_button`);
  actions.set(`${topRight}/stats_button`, 'result-stats');
  const layers: NativeLayer[] = [
    { name: CENTER, x: width / 2, y: height / 2 },
    { name: 'battle_end_top_left', x: 0, y: 0 },
    ...(stage === 'team' ? [{ name: topRight, x: width, y: 0 }] : []),
    ...(stage === 'player' ? [{ name: 'battle_end_player_top_left', x: 0, y: 0 }] : []),
    { name: buttons, x: width, y: height }
  ];
  const backgroundState = assets.state(native, 'battle_end_bg');
  for (const entry of native.describe('battle_end_bg', 1)) if (entry.path.includes('/')) {
    if (!entry.path.endsWith(`/bg_${outcome}`)) backgroundState.hidden.add(entry.path);
    else backgroundState.frames.set(entry.path, stage);
  }
  return {
    player,
    background: native.renderViewport(width, height, [{ name: 'battle_end_bg', x: width / 2, y: height / 2 }], backgroundState),
    content: native.renderViewport(width, height, layers, state),
    slots: members.filter(m => stage === 'team' || m.key === 'member_3').map(member => {
      const path = `${BRAWLERS}/${member.key}/hero_size`;
      const metadata = native.describe(modelSymbol, 3).find(entry => entry.path === `${modelSymbol}/${member.key}/hero_size`);
      if (!metadata) throw new Error(`Native result model frame is missing: ${member.key}`);
      const animation: ResultActorSlot['animation'] = outcome === 'draw' ? 'idle' : (solo ? result.victory : member.fighter.team === result.team) ? 'win' : 'lose';
      return { ...member, path, rect: native.data.texts[metadata.id], animation };
    })
  };
}

export function resultActorSlots(root: HTMLElement, layout: ReturnType<typeof nativeResults>): ResultActorSlot[] {
  return layout.slots.map(({ path, rect, fighter, animation }) => {
    const element = root.querySelector<SVGGraphicsElement>(`[data-native-path="${path}"]`);
    const matrix = element?.getScreenCTM();
    if (!matrix) throw new Error(`Native result model transform is missing: ${path}`);
    const foot = new DOMPoint((rect.left + rect.right) / 2, rect.bottom).matrixTransform(matrix);
    const head = new DOMPoint((rect.left + rect.right) / 2, rect.top).matrixTransform(matrix);
    const left = new DOMPoint(rect.left, rect.bottom).matrixTransform(matrix), right = new DOMPoint(rect.right, rect.bottom).matrixTransform(matrix);
    return { id: fighter.brawler.id, isLocalPlayer: fighter.id === layout.player.id, x: foot.x, y: foot.y, width: Math.hypot(right.x - left.x, right.y - left.y), height: Math.hypot(foot.x - head.x, foot.y - head.y), context: 'result', animation };
  });
}
