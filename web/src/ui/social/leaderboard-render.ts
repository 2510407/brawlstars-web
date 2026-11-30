import { layoutNativeText, type NativeState, type NativeUI } from '../core/native';
import { buffiesDisplayBounds } from '../progression/buffies-geometry';
import type { LeaderboardRequest, LeaderboardRow, LeaderboardSelection } from './leaderboard-model';

export const LEADERBOARD_SCENE = {
  body: 'leaderboards_popup', player: 'leaderboard_player_item', club: 'leaderboard_band_item',
  designHeight: 576, rowTop: 5, scoreReference: '99', memberCapacity: 30,
  totalTid: 'TID_LEADERBOARD_TAB_TOTAL', heroesTid: 'TID_LEADERBOARD_TAB_HEROES', clubsTid: 'TID_LEADERBOARD_TAB_CLANS',
  playerMissingTid: 'TID_PLAYER_DATA_MISSING', clubMissingTid: 'TID_ALLIANCE_DATA_MISSING', membersTid: 'TID_CLAN_INFO_MEMBERS',
} as const;

const bindingCache = new WeakMap<NativeUI, Map<string, { path: string; id: number }[]>>();
function nodes(native: NativeUI, root: string) {
  let cache = bindingCache.get(native);
  if (!cache) bindingCache.set(native, cache = new Map());
  let result = cache.get(root);
  if (!result) { result = native.describe(root, 32); cache.set(root, result); }
  return result;
}
export function leaderboardNode(native: NativeUI, root: string, relative: string, optional = false) {
  const exact = nodes(native, root).find(node => node.path === `${root}/${relative}`);
  const matches = exact ? [exact] : nodes(native, root).filter(node => node.path.endsWith(`/${relative}`));
  if (matches.length === 0 && optional) return undefined;
  if (matches.length !== 1) throw new Error(`Leaderboard binding is missing or ambiguous: ${root}/${relative}`);
  return matches[0];
}
function textAt(native: NativeUI, state: NativeState, root: string, relative: string, value: string) {
  const node = leaderboardNode(native, root, relative)!;
  if (!native.data.texts[node.id]) throw new Error(`Leaderboard field is not text: ${node.path}`);
  state.text!.set(node.path, value);
}
export function leaderboardText(texts: Record<string, string>, tid: string) {
  const value = texts[tid];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Leaderboard localization is missing: ${tid}`);
  return value.replace(/\\n/g, '\n');
}
function matrixAt(native: NativeUI, root: string, path: string) {
  const slash = path.lastIndexOf('/'), parent = path.slice(0, slash), leaf = path.slice(slash + 1);
  const parentNode = nodes(native, root).find(node => node.path === parent);
  const clip = parentNode && native.data.clips[parentNode.id], slot = clip?.names.indexOf(leaf);
  const entry = slot === undefined ? undefined : clip?.frames[0].find(entry => entry[0] === slot);
  const matrix = entry && native.data.matrices[entry[1]];
  if (!matrix) throw new Error(`Leaderboard placement is missing: ${path}`);
  return [...matrix] as typeof matrix;
}

export function leaderboardViewport(native: NativeUI, width: number, height: number) {
  const root = LEADERBOARD_SCENE.body, fieldNode = leaderboardNode(native, root, 'list_container')!;
  const field = native.data.texts[fieldNode.id], matrix = matrixAt(native, root, fieldNode.path);
  if (!field || matrix[1] !== 0 || matrix[2] !== 0 || matrix[0] !== 1 || matrix[3] !== 1) throw new Error('Leaderboard list field geometry changed');
  const listHeight = Math.fround(Math.fround(field.bottom - Math.fround(LEADERBOARD_SCENE.designHeight + field.top)) + height);
  if (!Number.isFinite(listHeight) || listHeight <= 0) throw new Error('Leaderboard list viewport has no height');
  return { left: width / 2 + Math.floor(Math.fround(matrix[4] + field.left)), top: Math.floor(Math.fround(matrix[5] + field.top)), width: field.right - field.left, height: listHeight };
}

export function leaderboardHeroViewport(native: NativeUI, width: number, height: number) {
  const node = leaderboardNode(native, LEADERBOARD_SCENE.body, 'brawler')!;
  const field = native.data.texts[node.id], matrix = matrixAt(native, LEADERBOARD_SCENE.body, node.path);
  const top = matrix[5] + field.top;
  return { left: width / 2 + matrix[4] + field.left, top, width: field.right - field.left, height: height - top };
}

export function leaderboardBodyState(native: NativeUI, texts: Record<string, string>, selection: LeaderboardSelection, height: number, context?: Pick<LeaderboardRequest, 'scope' | 'region' | 'country'>): NativeState {
  const root = LEADERBOARD_SCENE.body;
  const state: NativeState = { text: new Map(), frames: new Map(), hidden: new Set(), actions: new Map(), transforms: new Map() };
  const tabs = [
    ['tab3_1', 1, LEADERBOARD_SCENE.totalTid, 'totaltrophies_txt', 'total'],
    ['tab3_2', 2, LEADERBOARD_SCENE.clubsTid, 'bands_txt', 'clubs'],
    ['tab3_3', 0, LEADERBOARD_SCENE.heroesTid, 'brawlers_txt', 'heroes'],
    ['tab2_1', 6, LEADERBOARD_SCENE.totalTid, 'tab_txt/txt', 'total'],
    ['tab2_2', 5, LEADERBOARD_SCENE.heroesTid, 'tab_txt/txt', 'heroes'],
  ] as const;
  for (const [tab, type, tid, field, action] of tabs) {
    const node = leaderboardNode(native, root, tab)!;
    textAt(native, state, root, `${tab}/${field}`, leaderboardText(texts, tid));
    state.frames!.set(node.path, selection.listType === type ? 0 : 1);
    state.actions!.set(node.path, `leaderboards:tab:${action}`);
    if (tab.startsWith('tab3_') ? selection.group === 'legacy' : selection.group === 'prestige') state.hidden!.add(node.path);
  }
  for (const name of ['total_trophies_button', 'bands_button', 'brawlers_button', 'brawler_select', 'list_container', 'player_position']) {
    const node = leaderboardNode(native, root, name, true);
    if (node) state.hidden!.add(node.path);
  }
  for (const [name, scope] of [['tab1', 'region'], ['tab2', 'country']] as const) {
    const node = leaderboardNode(native, root, name)!;
    if (!context) { state.hidden!.add(node.path); continue; }
    const label = scope === 'region' ? leaderboardText(texts, `TID_REGION_${context.region}`)
      : leaderboardText(texts, 'TID_LEADERBOARD_LOCAL').replaceAll('<COUNTRY>', context.country);
    textAt(native, state, root, `${name}/tab_txt/txt`, label);
    state.frames!.set(node.path, scope === context.scope ? 0 : 1);
    state.actions!.set(node.path, `leaderboards:scope:${scope}`);
  }
  const background = leaderboardNode(native, root, 'list_bg', true);
  if (background) {
    const bounds = buffiesDisplayBounds(native.data, background.id), matrix = matrixAt(native, root, background.path);
    const originalHeight = (bounds[3] - bounds[1]) * matrix[3];
    if (originalHeight <= 0) throw new Error('Leaderboard list background has no height');
    matrix[3] = Math.fround((originalHeight + height - LEADERBOARD_SCENE.designHeight) / (bounds[3] - bounds[1]));
    state.transforms!.set(background.path, matrix);
  }
  return state;
}

export type LeaderboardMeasure = (text: string, size: number) => number;
export function leaderboardScoreOffsets(referenceWidth: number, currentWidth: number, align: number, iconPresent = true) {
  const reference = Math.fround(referenceWidth), current = Math.fround(currentWidth);
  if (![reference, current].every(value => Number.isFinite(value) && value >= 0) || !Number.isInteger(align) || align < 0 || align > 15) throw new Error('Leaderboard score measurements are invalid');
  const delta = Math.fround(Math.fround(reference - current) * 0.5);
  return { icon: iconPresent && (align === 0 || align === 2) ? delta : 0, text: iconPresent && align === 0 ? delta : 0 };
}
let measurement: CanvasRenderingContext2D | null | undefined;
export function browserMeasure(text: string, size: number) {
  if (measurement === undefined) measurement = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!measurement) throw new Error('Leaderboard text measurement is unavailable');
  measurement.font = `${size}px Lilita`;
  return measurement.measureText(text).width;
}

export function scoreAt(native: NativeUI, state: NativeState, root: string, container: string, score: number, measure: LeaderboardMeasure) {
  const fieldNode = leaderboardNode(native, root, `${container}/trophies_txt`)!, icon = leaderboardNode(native, root, `${container}/trophy_icon`)!;
  const field = native.data.texts[fieldNode.id], content = String(score);
  if (!field) throw new Error('Leaderboard score field changed');
  const referenceSize = layoutNativeText(field, LEADERBOARD_SCENE.scoreReference, measure).size;
  const currentSize = layoutNativeText(field, content, measure).size;
  const align = field.align & 15;
  const shift = leaderboardScoreOffsets(measure(LEADERBOARD_SCENE.scoreReference, referenceSize), measure(content, currentSize), align);
  if (align === 0 || align === 2) {
    const matrix = matrixAt(native, root, icon.path); matrix[4] = Math.fround(Math.fround(matrix[4]) + shift.icon); state.transforms!.set(icon.path, matrix);
    if (align === 0) { const matrix = matrixAt(native, root, fieldNode.path); matrix[4] = Math.fround(Math.fround(matrix[4]) + shift.text); state.transforms!.set(fieldNode.path, matrix); }
  }
  state.text!.set(fieldNode.path, content);
}

export function leaderboardRowState(native: NativeUI, texts: Record<string, string>, row: LeaderboardRow, options: { measure?: LeaderboardMeasure; icon?: (key: string, row: LeaderboardRow) => string | undefined } = {}): NativeState {
  const root = row.kind === 'club' ? LEADERBOARD_SCENE.club : LEADERBOARD_SCENE.player;
  const state: NativeState = { text: new Map(), frames: new Map(), hidden: new Set(), transforms: new Map(), fragments: new Map(), images: new Map() };
  const background = leaderboardNode(native, root, 'bg')!;
  state.frames!.set(background.path, row.self ? 0 : row.ordinal & 1 ? 2 : 1);
  textAt(native, state, root, 'order_txt', row.ordinal < 0 ? '-' : String(row.ordinal + 1));
  scoreAt(native, state, root, 'trophies', row.score, options.measure ?? browserMeasure);
  const entity = row.kind === 'club' ? row.club : row.player;
  if (row.kind === 'club') {
    textAt(native, state, root, 'clan_name_txt', entity ? entity.name : leaderboardText(texts, LEADERBOARD_SCENE.clubMissingTid));
    state.hidden!.add(leaderboardNode(native, root, 'icon_family_friendly')!.path);
    if (row.club) {
      textAt(native, state, root, 'member_count_txt', `${row.club.members}/${LEADERBOARD_SCENE.memberCapacity}`);
      textAt(native, state, root, 'members_title_txt', leaderboardText(texts, LEADERBOARD_SCENE.membersTid));
    }
  } else {
    textAt(native, state, root, 'player_name_txt', entity ? entity.name : leaderboardText(texts, LEADERBOARD_SCENE.playerMissingTid));
    for (const name of ['spectate_icon', 'pro_league_points', 'rank_icon', 'prestige_icon']) {
      const node = leaderboardNode(native, root, name, true); if (node) state.hidden!.add(node.path);
    }
    for (const name of ['prestige_trophies', 'total_prestige_icon']) {
      const node = leaderboardNode(native, root, name, true);
      if (node && row.totalPrestige === 0) state.hidden!.add(node.path);
    }
    if (row.totalPrestige > 0) {
      textAt(native, state, root, 'total_prestige_icon/amount/txt', String(row.totalPrestige));
      state.hidden!.add(leaderboardNode(native, root, 'trophies')!.path);
      if (leaderboardNode(native, root, 'prestige_trophies', true)) scoreAt(native, state, root, 'prestige_trophies', row.score, options.measure ?? browserMeasure);
    }
  }
  const iconNode = leaderboardNode(native, root, row.kind === 'club' ? 'clan_badge_ph' : 'player_icon')!;
  if (entity?.icon && row.kind === 'player' && !options.icon) {
    const thumbnail = leaderboardNode(native, root, 'player_icon/thumbnail_ph')!;
    const [left, top, right, bottom] = native.sourceBounds(thumbnail.id);
    const size = Math.min(right - left, bottom - top);
    state.images!.set(thumbnail.path, { href: '/assets/native/profile/avatar.png', x: (left + right - size) / 2, y: (top + bottom - size) / 2, width: size, height: size });
  } else if (entity?.icon) {
    const fragment = options.icon?.(entity.icon, row);
    if (fragment === undefined) throw new Error('Leaderboard icon has no resolved local renderer');
    state.fragments!.set(iconNode.path, fragment);
  } else state.hidden!.add(iconNode.path);
  return state;
}
