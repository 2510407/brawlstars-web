import { bindActorRotationArea } from '../collection/actor-rotation-area';
import { CURRENCY_HEADERS, dailyQuestsUnlocked, readProgression } from '../../platform/progression/progression';
import { MODE_INFO } from '../../game/core/config';
import type { Arena, GameData } from '../../game/core/types';
import type { ProfileStore } from '../../platform/profile/profile';
import type { FriendlyRoom } from '../../platform/social/friendly-room';
import { NativeUI, type NativeLayer, type NativeState } from '../core/native';
import { type NativeAssets, viewport } from '../shell/native-assets';
import { HOME_TROPHY_CONTAINER, homeTrophyRewardBindings } from './home-trophy-reward-binding';
import { bindHomeTrophyBar } from './home-trophy-bar-binding';

const HIDDEN_COMPONENTS = new Set(['notification', 'hit_area', 'bounds', 'button_navi_login_calendar', 'button_navi_login_calendar_1', 'button_navi_login_calendar_2', 'button_navi_login_calendar_3', 'esports_tooltip', 'button_pending_donation', 'players_online_debug_txt', 'button_value_list', 'team_info', 'button_navi_collab', 'btn_brawler_early_access', 'button_cctv', 'hamburger_menu', 'button_navi_daily_streak', 'button_brawler_quest', 'panel_player_online_ph_right', 'panel_player_online_ph_left', 'panel_player_online_ph_left_left', 'panel_player_online_right_right', 'ranked_diamond_format_tooltip', 'button_random_reward', 'button_random_reward_3', 'button_random_reward_6', 'brawl_button_roguelite', 'competitive_pass_points_button', 'party_mode_container', 'button_skin_selector', 'button_quick_chat', 'mastery', 'collab_item_lobby', 'icon_roomleader', 'max_container']);
const BOTTOM_COMPONENTS = new Set(['brawl_container', 'event_container', 'daily_wins_track']);
const EVENT_COMPONENTS = new Set(['button_mode', 'button_info']);
const ACTIONS = new Map([['button_navi_brawlers', 'brawlers'], ['brawl_button', 'play'], ['button_mode', 'modes'], ['button_hamburger', 'menu'], ['button_player_card', 'profile'], ['button_trophy_road', 'trophies'], ['button_news', 'news'], ['button_info', 'event-info'], ['button_navi_shop', 'shop'], ['button_navi_buddy_shop', 'buffies'], ['button_recruit_road', 'collection'], ['button_navi_friends', 'friends'], ['button_navi_clan', 'club'], ['button_navi_team', 'team'], ['button_quests', 'quests'], ['button_brawl_pass', 'pass'], ['button_navi_esports', 'esports']]);
const LABELS = new Map([['button_navi_brawlers', 'BRAWLERS'], ['button_navi_shop', 'SHOP'], ['button_navi_buddy_shop', 'BUFFIES'], ['button_navi_esports', 'ESPORTS'], ['button_recruit_road', 'STARR ROAD'], ['button_navi_friends', 'FRIENDS'], ['button_navi_team', 'TEAM UP'], ['button_navi_clan', 'CLUB'], ['button_news', 'NEWS'], ['button_quests', 'QUESTS'], ['button_brawl_pass', 'BRAWL PASS'], ['brawl_button', 'PLAY']]);
const LOBBY_LAYOUT = { recruitLabelBottomInset: 3, recruitIconLabelGap: 3 } as const;
const MODE_ICON_EXPORTS = { GemGrab: 'event_icon_gemgrab', Showdown: 'event_icon_survival', Bounty: 'event_icon_wanted', BrawlBall: 'event_icon_brawlball' } as const;
const UNAVAILABLE_STATE_PATHS = new Set([
  'mainscreen_hud_right/button_navi_team/count_txt',
]);
const PASS_ACCOUNT_FIELDS = new Set(['tier_number_txt', 'value_txt', 'bp_discount']);
const RESOURCE_FLOW = ['header_gem_resource', 'header_craft_resource', 'header_legendary_trophy_resource', 'header_power_points_resource', 'header_cosmetic_coins_resource', 'header_collab_resource', 'header_event_currency'] as const;

function sourceChild(native: NativeUI, parent: number, name: string) {
  const clip = native.data.clips[parent], index = clip.names.indexOf(name);
  const element = clip.frames[0].find(e => e[0] === index);
  if (!element) throw new Error(`Lobby placement is missing: ${name}`);
  return { id: clip.children[index], matrix: [...native.data.matrices[element[1]]] as [number, number, number, number, number, number] };
}

export function nativeResourceHeaderPositions(native: NativeUI, hidden: ReadonlySet<string>) {
  const root = 'mainscreen_hud_top_right/top_resources_movable';
  const resources = sourceChild(native, native.data.exports.mainscreen_hud_top_right, 'top_resources_movable');
  const gem = sourceChild(native, resources.id, 'header_gem_resource'), coin = sourceChild(native, resources.id, 'header_craft_resource'), f32 = Math.fround;
  let cursor = f32(gem.matrix[4]); const pitch = f32(f32(coin.matrix[4]) - cursor);
  const positions = new Map<string, [number, number, number, number, number, number]>();
  for (const name of RESOURCE_FLOW) {
    const path = root + '/' + name; if (hidden.has(path)) continue;
    const child = sourceChild(native, resources.id, name); child.matrix[4] = cursor;
    positions.set(path, child.matrix); cursor = f32(cursor + pitch);
  }
  return positions;
}

function layoutLobbyControls(native: NativeUI, state: NativeState) {
  const transforms = state.transforms ??= new Map();
  const roadPath = 'mainscreen_hud_left/button_recruit_road';
  const road = sourceChild(native, native.data.exports.mainscreen_hud_left, 'button_recruit_road');
  const plate = sourceChild(native, road.id, ''), icon = sourceChild(native, road.id, 'icon_ph'), label = sourceChild(native, road.id, 'progress_txt');
  const plateBounds = native.sourceBounds(plate.id), iconBounds = native.sourceBounds(icon.id), field = native.data.texts[label.id];
  const labelBottom = plate.matrix[3] * plateBounds[3] + plate.matrix[5] - LOBBY_LAYOUT.recruitLabelBottomInset;
  label.matrix[5] = labelBottom - field.bottom;
  icon.matrix[5] = label.matrix[5] + field.top - LOBBY_LAYOUT.recruitIconLabelGap - icon.matrix[3] * iconBounds[3];
  transforms.set(roadPath + '/icon_ph', icon.matrix); transforms.set(roadPath + '/progress_txt', label.matrix);
  state.hidden!.add(roadPath + '/progress_bar');
  for (const [path, matrix] of nativeResourceHeaderPositions(native, state.hidden!)) transforms.set(path, matrix);
}

export function nativeHome(assets: NativeAssets, store: ProfileStore, data: GameData, arena: Arena, friendly?: FriendlyRoom) {
  const native = assets.ui;
  const { width, height } = viewport();
  const layers: NativeLayer[] = [
    { name: 'mainscreen_center', x: width / 2, y: height / 2 },
    { name: 'mainscreen_hud_top', x: width / 2, y: 0 },
    { name: 'mainscreen_hud_bottom_left', x: 0, y: height },
    { name: 'mainscreen_hud_bottom_right', x: width, y: height },
    { name: 'mainscreen_hud_left', x: 0, y: height / 2 },
    { name: 'mainscreen_hud_right', x: width, y: height / 2 },
    { name: 'mainscreen_hud_top_left', x: 0, y: 0 },
    { name: 'mainscreen_hud_top_right', x: width, y: 0 }
  ];
  const hidden = new Set<string>();
  const frames = new Map<string, string | number>([['mainscreen_center', '3_players']]);
  frames.set('mainscreen_hud_top_left/button_competitive', 'default');
  frames.set('mainscreen_hud_top_left/button_competitive/rank_icon', 'bronze');
  const text = new Map<string, string>();
  const actions = new Map<string, string>();
  const state: NativeState = { hidden, frames, text, actions };
  const eventInfo = 'mainscreen_hud_bottom_right/event_container/button_mode/info';
  const eventClip = pathsForEvent(native);
  frames.set(eventInfo, eventClip.frames.length - 1);
  const selected = data.roster.find(b => b.id === (friendly?.brawlerId ?? store.value.selected))!;
  const paths = layers.flatMap(layer => native.describe(layer.name, 12));
  for (const entry of paths) {
    const parts = entry.path.split('/');
    const leaf = parts.at(-1)!;
    const parent = parts.at(-2) ?? '';
    if (HIDDEN_COMPONENTS.has(leaf) || /^panel_(own|other)_invite_/.test(leaf) || /^player_[2345]_area$/.test(leaf)) hidden.add(entry.path);
    if (leaf === 'button_navi_team') hidden.add(entry.path);
    if (parts[0] === 'mainscreen_hud_bottom_right' && parts.length === 2 && !BOTTOM_COMPONENTS.has(leaf)) hidden.add(entry.path);
    if (parent === 'brawl_container' && leaf !== 'brawl_button') hidden.add(entry.path);
    if (parent === 'event_container' && !EVENT_COMPONENTS.has(leaf)) hidden.add(entry.path);
    if (leaf === 'header_collab_resource' || leaf === 'header_event_currency' || leaf === 'header_legendary_trophy_resource'
      || leaf === 'header_cosmetic_coins_resource') hidden.add(entry.path);
    const action = ACTIONS.get(leaf);
    if (action) actions.set(entry.path, action);
    if (leaf === 'button_competitive') actions.set(entry.path, 'ranked');
    if (CURRENCY_HEADERS[leaf]) actions.set(entry.path, `home-resource:${CURRENCY_HEADERS[leaf]}`);
    if (leaf === 'button_quests') frames.set(entry.path, dailyQuestsUnlocked(store.value.progression) ? 'default' : 'locked');
    if (leaf === 'brawler_quest_bubble') hidden.add(entry.path);
    const parentLabel = LABELS.get(parent);
    if (parentLabel && ['txt', 'button_txt', 'TID_BRAWL', 'text'].includes(leaf)) text.set(entry.path, parentLabel);
    if (leaf === 'player_name_txt' && parts.includes('button_player_card')) text.set(entry.path, store.value.name);
    if (leaf === 'trophy_txt' || leaf === 'trophies_txt') text.set(entry.path, String(store.trophies));
    if (UNAVAILABLE_STATE_PATHS.has(entry.path)) hidden.add(entry.path);
    if ((parts.includes('button_brawl_pass') || parts.includes('button_vault_pass')) &&
        (PASS_ACCOUNT_FIELDS.has(leaf) || leaf === 'image_ph' && parts.includes('brawl_pass_reward_icon'))) hidden.add(entry.path);
    if (leaf === 'name_txt' && parts.includes('player_1_area')) text.set(entry.path, selected.name.toUpperCase());
    if (leaf === 'player_name_txt' && parts.includes('player_1_area')) text.set(entry.path, store.value.name);
    if (leaf === 'mode_txt') text.set(entry.path, MODE_INFO[arena.GameModeVariation].name);
    if (leaf === 'map_txt') text.set(entry.path, arena.displayName);
    if (leaf === 'txt' && parent === 'gamemode_txt') text.set(entry.path, MODE_INFO[arena.GameModeVariation].name);
    if (leaf === 'txt' && parent === 'location_txt') text.set(entry.path, arena.displayName);
    if (leaf === 'progress_txt' && parts.includes('button_trophy_road')) text.set(entry.path, String(store.trophies));
    if (leaf === 'progress_txt' && parts.includes('button_recruit_road')) text.set(entry.path, 'STARR ROAD');
    if (leaf === 'label_txt' && parts.includes('button_brawl_pass')) text.set(entry.path, 'BRAWL PASS');
    if (entry.labels.includes('idle') && !entry.labels.includes('ani_in')) frames.set(entry.path, 'idle');
    if (entry.labels.includes('default_lobby')) frames.set(entry.path, 'default_lobby');
    if (leaf === 'value_txt') { const key = CURRENCY_HEADERS[parent]; if (key) text.set(entry.path, String(readProgression(store.value.progression)?.balances[key] ?? '?')); }
    if (leaf === 'progress_txt' && parts.includes('player_1_area')) text.set(entry.path, String(store.value.trophies[selected.id] ?? 0));
    if (parent === 'upgrade_count_container' && leaf === 'level') text.set(entry.path, 'POWER');
    if (parent === 'upgrade_count_container' && leaf === 'txt') text.set(entry.path, '1');
    if (leaf === 'equipment_hub_button' && entry.labels.includes('no_items')) frames.set(entry.path, 'no_items');
    if (['trophy_bar_season', 'ranked_rank_icon', 'overcharge', 'tickets', 'infinity', 'player_status', 'bubble', 'pro_league', 'halloween', 'icon_brawler', 'exclamation', 'daily_wins_track'].includes(leaf)) hidden.add(entry.path);
    if (/^button_invite_player_[45]$/.test(leaf)) hidden.add(entry.path);
    if (leaf === 'button_invite_player_2' || leaf === 'button_invite_player_3') actions.set(`${entry.path}/@1`, 'team');
    if (leaf === 'score_container' && parts.includes('player_1_area')) actions.set(entry.path, 'brawler');
    if (parent === 'player_1_area' && leaf === 'player_name_txt') text.set(entry.path, selected.name.toUpperCase());
    if (leaf === 'brawler_ph' && parts.includes('player_1_area') && parts.includes('rank_icon')) assets.bindEmblem(state, entry.path, selected.id);
  }
  layoutLobbyControls(native, state);
  if (assets.battlelog) {
    const path = eventInfo + '/gamemode_icon/icon';
    const targetId = paths.find(entry => entry.path === path)?.id;
    const icon = MODE_ICON_EXPORTS[arena.GameModeVariation], source = assets.battlelog;
    if (targetId === undefined || source.data.exports[icon] === undefined) throw new Error('Lobby mode icon source binding is missing');
    const target = native.sourceBounds(targetId), bounds = source.sourceBounds(source.data.exports[icon]);
    const scale = Math.min((target[2] - target[0]) / (bounds[2] - bounds[0]), (target[3] - target[1]) / (bounds[3] - bounds[1]));
    const x = (target[0] + target[2] - scale * (bounds[0] + bounds[2])) / 2, y = (target[1] + target[3] - scale * (bounds[1] + bounds[3])) / 2;
    state.fragments = new Map([[path, `<g transform="translate(${x} ${y}) scale(${scale})">${source.fragment(icon)}</g>`]]);
  }
  if (!friendly) {
    const rewards = homeTrophyRewardBindings(assets, store);
    bindHomeTrophyBar(native, assets.homeTrophyRewardCatalogue, rewards.selection, state);
    frames.set(HOME_TROPHY_CONTAINER, rewards.selection
      ? rewards.selection.progress.ready ? 'trophy_road_ready' : 'trophy_road_inprogress'
      : 0);
    if (rewards.selection?.progress.ready) hidden.delete(HOME_TROPHY_CONTAINER + '/notification');
    for (const [path, transform] of rewards.transforms) (state.transforms ??= new Map()).set(path, transform);
    for (const [path, fragment] of rewards.fragments) (state.fragments ??= new Map()).set(path, fragment);
  }
  if (!friendly) bindActorRotationArea(native, state, 'mainscreen_center/player_1_area/area', 'home');
  if (friendly) {
    for (const entry of paths) {
      const leaf = entry.path.split('/').at(-1)!;
      if (entry.path.startsWith('mainscreen_hud_left/') && entry.path.split('/').length === 2 && leaf !== 'button_navi_brawlers') hidden.add(entry.path);
      if (leaf === 'button_hamburger') hidden.add(entry.path);
      if (leaf === 'brawl_button') actions.set(entry.path, 'friendly-play');
      if (leaf === 'button_mode') actions.set(entry.path, 'friendly-maps');
      if (leaf === 'button_navi_brawlers') actions.set(entry.path, 'friendly-brawlers');
      if (leaf === 'button_info') hidden.add(entry.path);
    }
  }
  const visibleLayers = friendly ? layers.filter(layer => ['mainscreen_hud_top', 'mainscreen_hud_bottom_right', 'mainscreen_hud_left', 'mainscreen_hud_top_right'].includes(layer.name)) : layers;
  return native.renderViewport(width, height, visibleLayers, state);
}

function pathsForEvent(native: NativeUI) {
  const entry = native.describe('mainscreen_hud_bottom_right', 4).find(e => e.path === 'mainscreen_hud_bottom_right/event_container/button_mode/info');
  if (!entry) throw new Error('Native event info binding is missing');
  return native.data.clips[entry.id];
}
