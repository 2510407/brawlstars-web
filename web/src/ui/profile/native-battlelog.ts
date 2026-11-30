import type { GameData, Mode } from '../../game/core/types';
import type { HistoryEntry, HistoryFighter } from '../../platform/profile/history';
import { escape } from '../core/icons';
import { NativeAssets, viewport } from '../shell/native-assets';
import type { NativeUI } from '../core/native';

export const HISTORY_LAYOUT = { scrollTop: 100, refreshMilliseconds: 1000, millisecondsPerSecond: 1000, secondsPerMinute: 60, minutesPerHour: 60, hoursPerDay: 24, monthDays: 30, monthThresholdDays: 40 } as const;
const ROOT = 'battlelog_popup';
const HIDDEN = new Set(['replay_button', 'share_replay_button', 'button_context', 'stats_button', 'pro_league_container', 'club_trophies', 'rank_info', 'mvp', 'tagteam_trophy_txt', 'tagteam_trophy_icon', 'position_txt']);

export interface BattlelogData {
  build: GameData['build'];
  modes: Record<Mode, { TID: string; GameModeIconName: string; Variation: string }>;
  portraits: Record<string, { path: string; export: string; offset: [number, number]; size: [number, number]; sha256: string }>;
}

export function historyMembers(entry: HistoryEntry): Partial<HistoryFighter>[] {
  if (!entry.participants) return [{ id: 0, brawler: entry.brawler }];
  const player = entry.participants.find(member => member.id === 0)!;
  return [player, ...entry.participants.filter(member => member.id !== 0 && member.team === player.team), ...entry.participants.filter(member => member.team !== player.team)];
}

export function formatHistoryTime(total: number, compact: boolean, texts: Record<string, string>) {
  const seconds = Math.max(0, Math.floor(total)), minutes = Math.floor(seconds / 60) % 60, hours = Math.floor(seconds / 3600) % 24, days = Math.floor(seconds / 86400);
  const months = days >= HISTORY_LAYOUT.monthThresholdDays ? Math.floor(days / HISTORY_LAYOUT.monthDays) : 0;
  const parts: string[] = [];
  if (months) parts.push(`${months}${texts.TID_TIME_MONTHS}`);
  const remainderDays = months ? days % HISTORY_LAYOUT.monthDays : days;
  if (remainderDays) parts.push(`${remainderDays}${texts.TID_TIME_DAYS}`);
  if (hours) parts.push(`${hours}${texts.TID_TIME_HOURS}`);
  if (minutes && (!compact || !days)) parts.push(`${minutes}${texts.TID_TIME_MINS}`);
  if (compact ? !hours && !days : seconds % 60 !== 0 || !parts.length) parts.push(`${seconds % 60}${texts.TID_TIME_SECS}`);
  return parts.join(' ');
}

export function updateBattlelogAges(root: HTMLElement, texts: Record<string, string>, now = Date.now()) {
  for (const row of root.querySelectorAll<HTMLElement>('[data-history-date]')) {
    const text = row.querySelector('[data-native-path$="/time_txt"] tspan');
    if (text) text.textContent = texts.TID_BATTLE_LOG_AGE.replace('<TIME>', formatHistoryTime((now - Date.parse(row.dataset.historyDate!)) / HISTORY_LAYOUT.millisecondsPerSecond, true, texts));
  }
}

function fieldRectangle(native: NativeUI, root: string, name: string) {
  const clip = native.data.clips[native.data.exports[root]], index = clip.names.indexOf(name);
  const frame = clip.frames[0].find(element => element[0] === index);
  const field = native.data.texts[clip.children[index]];
  if (!frame || !field) throw new Error(`Native history placeholder is unresolved: ${root}/${name}`);
  const matrix = native.data.matrices[frame[1]];
  return { x: matrix[4] + field.left, y: matrix[5] + field.top, width: field.right - field.left, height: field.bottom - field.top };
}

function entryMarkup(assets: NativeAssets, entry: HistoryEntry, data: GameData, now: number) {
  const native = assets.battlelog!, source = assets.battlelogData!;
  const solo = entry.mode === 'Showdown', root = solo ? 'battlelog_deathmatch_entry' : 'battlelog_tvst_entry';
  const state = { ...assets.state(native, root), symbols: new Map<string, string>() }, members = historyMembers(entry);
  const mode = source.modes[entry.mode];
  for (const node of native.describe(root, 10)) {
    const parts = node.path.split('/'), leaf = parts.at(-1)!;
    if (HIDDEN.has(leaf)) state.hidden.add(node.path);
    const slot = /^player_(\d+)$/.exec(leaf);
    if (slot && !members[Number(slot[1]) - 1]) state.hidden.add(node.path);
  }
  for (let index = 0; index < members.length; index++) {
    const member = members[index], path = `${root}/player_${index + 1}`;
    const portrait = member.brawler && source.portraits[member.brawler];
    const placeholder = native.describe(root, 3).find(node => node.path === `${path}/image_ph/image_ph`);
    if (!portrait || !placeholder) { state.hidden.add(path); continue; }
    const bounds = native.sourceBounds(placeholder.id);
    const sx = (bounds[2] - bounds[0]) / portrait.size[0], sy = (bounds[3] - bounds[1]) / portrait.size[1];
    state.images.set(`${path}/image_ph/image_ph`, { href: portrait.path, x: portrait.offset[0] * sx, y: portrait.offset[1] * sy, width: portrait.size[0] * sx, height: portrait.size[1] * sy });
    const own = member.id === 0;
    state.hidden.add(`${path}/${own ? 'name_txt' : 'own_name_txt'}`);
    state.text.set(`${path}/${own ? 'own_name_txt' : 'name_txt'}`, member.name ?? '');
    if (member.level === undefined) { state.hidden.add(`${path}/level_container`); state.hidden.add(`${path}/level_bg`); }
    else {
      state.text.set(`${path}/level_container/value_txt`, String(member.level));
      state.text.set(`${path}/level_container/label_txt`, assets.texts.TID_BATTLE_LOG_HERO_LEVEL_LABEL);
    }
    if (member.trophies === undefined) { state.hidden.add(`${path}/trophy_container`); state.hidden.add(`${path}/score_bg`); }
    else state.text.set(`${path}/trophy_container/trophies_txt`, String(member.trophies));
  }
  state.hidden.add(`${root}/mode/friendly`);
  state.text.set(`${root}/mode/pvp/txt`, '');
  state.symbols = new Map([[`${root}/game_mode_icon`, mode.GameModeIconName]]);
  const outcome = !solo && entry.team === -1 ? 2 : entry.victory ? 0 : 1;
  state.text.set(`${root}/result_txt`, assets.texts[`TID_BATTLE_LOG_${solo ? 'DEATHMATCH' : 'TVST'}_RESULT_${outcome}`].replace('<RANK>', String(entry.rank)));
  state.text.set(`${root}/trophy_txt`, `${entry.trophyChange > 0 ? '+' : ''}${entry.trophyChange}`);
  state.text.set(`${root}/gamemode_txt`, assets.texts[mode.TID]);
  state.text.set(`${root}/location_txt`, data.maps.find(arena => arena.Name === entry.arena)?.displayName ?? '');
  state.text.set(`${root}/time_txt`, assets.texts.TID_BATTLE_LOG_AGE.replace('<TIME>', formatHistoryTime((now - Date.parse(entry.date)) / HISTORY_LAYOUT.millisecondsPerSecond, true, assets.texts)));
  state.text.set(`${root}/game_time_txt`, formatHistoryTime(entry.duration, false, assets.texts));
  state.text.set(`${root}/versus_txt`, assets.texts.TID_BATTLE_LOG_TVST_VERSUS);
  state.text.set(`${root}/no_replay_txt`, assets.texts.TID_BATTLE_LOG_REPLAY_INFO_REPLAYS_DISABLED);
  const bounds = native.sourceBounds(native.data.exports[root]), width = bounds[2] - bounds[0], height = bounds[3] - bounds[1];
  return `<article class="native-battlelog-entry" data-history-mode="${entry.mode}" data-history-date="${escape(entry.date)}" style="height:calc(${height}px * var(--ui-scale))" aria-label="${escape(assets.texts[mode.TID])}">${native.render(width, height, [{ name: root, x: -bounds[0], y: -bounds[1] }], state)}</article>`;
}

export function nativeBattlelog(assets: NativeAssets, entries: HistoryEntry[], data: GameData, now = Date.now()) {
  const native = assets.battlelog;
  if (!native || !assets.battlelogData) throw new Error('Native battle log has not been loaded');
  const { width, height } = viewport(), state = assets.state(native, ROOT);
  state.text.set(`${ROOT}/popup/title_txt`, assets.texts.TID_BATTLE_LOG_TITLE);
  state.hidden.add(`${ROOT}/popup/title2_txt`); state.hidden.add(`${ROOT}/list_container`);
  state.actions.set(`${ROOT}/popup/close_button`, 'close'); state.actions.set(`${ROOT}/popup/back_button`, 'close');
  if (entries.length) state.hidden.add(`${ROOT}/no_entries_txt`);
  else state.text.set(`${ROOT}/no_entries_txt`, assets.texts.TID_BATTLE_LOG_NO_ENTRIES);
  const list = fieldRectangle(native, ROOT, 'list_container');
  const content = entries.map(entry => entryMarkup(assets, entry, data, now)).join('');
  return `${assets.backdrop()}${native.renderViewport(width, height, [{ name: ROOT, x: width / 2, y: 0 }], state)}<section class="native-battlelog-list" tabindex="0" aria-label="${escape(assets.texts.TID_BATTLE_LOG_TITLE)}" style="left:calc(${width / 2 + list.x}px * var(--ui-scale));top:calc(${HISTORY_LAYOUT.scrollTop}px * var(--ui-scale));width:calc(${list.width}px * var(--ui-scale));height:calc(${height - HISTORY_LAYOUT.scrollTop}px * var(--ui-scale))">${content}</section>`;
}
