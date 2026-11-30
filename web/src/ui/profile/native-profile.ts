import { bindActorRotationArea } from '../collection/actor-rotation-area';
import type { GameData } from '../../game/core/types';
import { PROFILE_POLICY, type ProfileStore } from '../../platform/profile/profile';
import { escape } from '../core/icons';
import { NativeAssets, viewport } from '../shell/native-assets';
import { NativeUI } from '../core/native';
import { nativeHeader } from '../core/native-screens';
import type { ResultActorSlot } from '../combat/native-results';
import { renderProfileBackground } from './profile-background';
import { localSocial } from '../../platform/social/local-social';
import { profileBadgeState } from './profile-badges';
export { PROFILE_TROPHY_TIERS, profileTrophyTier } from '../progression/native-trophy-tier';

const ROOT = 'popup_profile';
export const PROFILE_LAYOUT = { unknown: '—', renameTop: 130 } as const;

export function profileBrawlerRows(count: number, columns: number, expanded: boolean) {
  return count > columns ? expanded ? Math.ceil(count / columns) : 2 : 1;
}

export function profileScrollGeometry(areaMatrix: readonly number[], field: { left: number; top: number; right: number; bottom: number }, statsMatrix: readonly number[]) {
  const left = areaMatrix[4] + field.left, top = areaMatrix[5] + field.top;
  return {
    left, top,
    width: field.right - field.left,
    height: field.bottom - field.top,
    contentX: statsMatrix[4] - left,
    contentY: statsMatrix[5] - top,
  };
}

function child(native: NativeUI, root: string, name: string) {
  const clip = native.data.clips[native.data.exports[root]], index = clip.names.indexOf(name);
  if (index < 0) throw new Error(`Native profile field is missing: ${root}/${name}`);
  const element = clip.frames[0].find(([i]) => i === index);
  if (!element) throw new Error(`Native profile field has no frame: ${root}/${name}`);
  return { id: clip.children[index], matrix: native.data.matrices[element[1]] };
}

export function nativeProfile(assets: NativeAssets, store: ProfileStore, data: GameData, expanded = false) {
  const native = assets.profile;
  if (!native) throw new Error('Native profile has not been loaded');
  if (!assets.profileBackground) throw new Error('Profile background has not been loaded');
  const { width, height } = viewport(), state = assets.state(native, ROOT);
  const favorite = data.roster.find(b => b.id === store.value.favorite);
  if (!favorite) throw new Error('Local favorite brawler is unresolved');
  state.frames.set(ROOT, 'your_profile'); state.frames.set(`${ROOT}/battle_card`, 'you');
  for (const path of ['profile_stats', 'favorite_brawler', 'tag_txt', 'name_color_button', 'catalog_button', 'button_sc_id', 'button_qr', 'thumbnail_container/edit_pic_icon']) state.hidden.add(`${ROOT}/${path}`);
  state.text.set(`${ROOT}/scroll_area`, '');
  for (const name of ['mastery', 'emblem_icon', 'frame_ph', 'frame_front_ph', 'player_image_1_ph', 'player_image_2_ph', 'fame_tier_ph', 'player_title_prestige', 'player_title', 'rank_icon', 'frame_front_levels_ph', 'emote', 'fame_tier_top_ph']) state.hidden.add(`${ROOT}/battle_card/${name}`);
  state.text.set(`${ROOT}/button_name/label_txt`, store.value.name);
  state.text.set(`${ROOT}/battle_card/player_name/txt`, store.value.name);
  state.text.set(`${ROOT}/button_favorite_brawler/txt`, favorite.name.toUpperCase());
  bindActorRotationArea(native, state, `${ROOT}/battle_card/hero_item/hero_area/hero_rotate`, 'profile');
  state.actions.set(`${ROOT}/button_name`, 'profile-name');
  state.actions.set(`${ROOT}/button_favorite_brawler`, 'profile-favorite');
  const avatar = assets.profileData!.avatar;
  state.images.set(`${ROOT}/thumbnail_container/thumbnail_ph`, { href: avatar.path, x: avatar.offset[0], y: avatar.offset[1], width: avatar.size[0], height: avatar.size[1] });
  const statsChild = child(native, ROOT, 'profile_stats');
  const stats = new NativeUI({ ...native.data, exports: { profile_stats: statsChild.id } });
  const values = assets.state(stats, 'profile_stats'), p = 'profile_stats/';
  for (const name of ['private_profile_txt', 'stats_extra', 'stats_winstreak']) values.hidden.add(p + name);
  for (const name of ['prestige_icons_group', 'total_prestige']) values.hidden.add(p + 'stats_brawlers/' + name);
  values.frames.set(p + 'stats_brawlers/collected', 'default');
  values.text.set(p + 'stats_brawlers/collected/txt', `${data.roster.length}/${data.roster.length}`);
  values.actions.set(p + 'stats_brawlers/see_all_button', 'profile-expand');
  if (expanded) values.text.set(p + 'stats_brawlers/see_all_button/TID_PRESTIGE_SEE_ALL', 'SHOW LESS');
  values.text.set(p + 'stats_trophies/current/txt', String(store.trophies));
  values.text.set(p + 'stats_trophies/highest/txt', String(store.value.statistics.highestTrophies ?? PROFILE_LAYOUT.unknown));
  if (store.value.statistics.highestTrophies !== null && store.value.statistics.highestTrophies <= store.trophies) values.hidden.add(p + 'stats_trophies/highest');
  values.hidden.add(p + 'stats_trophies/trophy_world_icon');
  for (const name of ['highest_rank_icon', 'current_rank_icon', 'reputation']) values.hidden.add(p + 'stats_ranked/' + name);
  for (const name of ['highest_elo', 'current_elo']) values.text.set(p + `stats_ranked/${name}/txt`, PROFILE_LAYOUT.unknown);
  values.text.set(p + 'stats_wins/stat_2_container/txt2', String(store.value.statistics.wins3v3 ?? PROFILE_LAYOUT.unknown));
  values.text.set(p + 'stats_wins/stat_3_container/txt2', String(store.value.statistics.winsShowdown ?? PROFILE_LAYOUT.unknown));
  const club = localSocial.club();
  values.text.set(p + 'stats_club/clan_name_txt', club?.name ?? 'NO CLUB');
  values.text.set(p + 'stats_club/clan_role_txt', club?.membersList.find(member => member.id === 'local-player')?.role ?? (club ? 'Member' : ''));
  for (const name of ['clan_badge_ph', 'info_button', 'edit_button']) values.hidden.add(p + 'stats_club/' + name);
  const config = assets.profileData!.prestigeList, columns = config.int.column_count;
  const rows = profileBrawlerRows(data.roster.length, columns, expanded);
  const delta = (rows - config.int.row_count) * config.float.row_height;
  const brawlers = child(stats, 'profile_stats', 'stats_brawlers');
  const section = new NativeUI({ ...native.data, exports: { section: brawlers.id } });
  const group = child(section, 'section', 'prestige_icons_group');
  if (delta) {
    for (const name of ['stats_wins', 'stats_club', 'stats_extra', 'stats_winstreak']) {
      const entry = child(stats, 'profile_stats', name);
      values.transforms.set(p + name, [...entry.matrix.slice(0, 5), entry.matrix[5] + delta] as [number, number, number, number, number, number]);
    }
    const button = child(section, 'section', 'see_all_button');
    values.transforms.set(p + 'stats_brawlers/see_all_button', [...button.matrix.slice(0, 5), button.matrix[5] + delta] as [number, number, number, number, number, number]);
  }
  const bg = child(section, 'section', 'bg'), bgBounds = native.sourceBounds(bg.id);
  const measuredHeight = (bgBounds[3] - bgBounds[1]) * bg.matrix[3];
  values.transforms.set(p + 'stats_brawlers/bg', [bg.matrix[0], bg.matrix[1], bg.matrix[2],
    (measuredHeight + delta) / measuredHeight, bg.matrix[4], bg.matrix[5]]);
  const area = child(native, ROOT, 'scroll_area'), field = native.data.texts[area.id];
  const scroll = profileScrollGeometry(area.matrix, field, statsChild.matrix);
  const paneWidth = scroll.width, paneHeight = Math.min(scroll.height, height / 2 - scroll.top);
  const bounds = stats.sourceBounds(statsChild.id), contentHeight = bounds[3] + scroll.contentY + delta;
  const paneTop = height / 2 + scroll.top;
  const ranked = [...data.roster].sort((a, b) => (store.value.trophies[b.id] ?? 0) - (store.value.trophies[a.id] ?? 0));
  const icons = ranked.slice(0, rows * columns).map((brawler, index) => {
    const controls = assets.profileBadges!.forBrawler(brawler), icon = 'trophy_tier_icon';
    const state = profileBadgeState(brawler, store.value.trophies[brawler.id] ?? 0);
    const bounds = controls.sourceBounds(controls.data.exports[icon], state.frames.get(icon)!);
    const scale = Math.min(config.float.emblem_width / (bounds[2] - bounds[0]), config.float.emblem_height / (bounds[3] - bounds[1]));
    const x = scroll.contentX + brawlers.matrix[4] + group.matrix[4] + config.vector2.offset[0] + index % columns * config.float.column_width;
    const y = scroll.contentY + brawlers.matrix[5] + group.matrix[5] + config.vector2.offset[1] + Math.floor(index / columns) * config.float.row_height;
    return `<button class="native-profile-emblem" data-action="inspect-brawler" data-value="${brawler.id}" aria-label="${escape(brawler.name)}" style="left:calc(${x - config.float.emblem_width / 2}px * var(--ui-scale));top:calc(${y - config.float.emblem_height / 2}px * var(--ui-scale));width:calc(${config.float.emblem_width}px * var(--ui-scale));height:calc(${config.float.emblem_height}px * var(--ui-scale))">${controls.render(config.float.emblem_width, config.float.emblem_height, [{ name: icon, x: config.float.emblem_width / 2 - (bounds[0] + bounds[2]) * scale / 2, y: config.float.emblem_height / 2 - (bounds[1] + bounds[3]) * scale / 2, scale }], state)}</button>`;
  }).join('');
  return `${renderProfileBackground(assets.profileBackground, width, height)}<div class="native-profile-art">${native.renderViewport(width, height, [{ name: ROOT, x: width / 2, y: height / 2 }], state)}</div>${nativeHeader(assets, '')}<section class="native-profile-scroll" tabindex="0" aria-label="Profile statistics" style="left:calc(${width / 2 + scroll.left}px * var(--ui-scale));top:calc(${paneTop}px * var(--ui-scale));width:calc(${paneWidth}px * var(--ui-scale));height:calc(${Math.min(paneHeight, height - paneTop)}px * var(--ui-scale))"><div style="position:relative;height:calc(${contentHeight}px * var(--ui-scale))">${stats.render(paneWidth, contentHeight, [{ name: 'profile_stats', x: scroll.contentX, y: scroll.contentY }], values)}${icons}</div></section>`;
}

export function profileActorSlot(root: HTMLElement, assets: NativeAssets, id: string): ResultActorSlot {
  const path = `${ROOT}/battle_card/hero_item/hero_area/hero_ph`;
  const metadata = assets.profile!.describe(ROOT, 6).find(entry => entry.path === path);
  const field = metadata && assets.profile!.data.texts[metadata.id];
  const matrix = root.querySelector<SVGGraphicsElement>(`[data-native-path="${path}"]`)?.getScreenCTM();
  const areaMatrix = root.querySelector<SVGGraphicsElement>(`[data-native-path="${ROOT}/battle_card/hero_item/hero_area"]`)?.getScreenCTM();
  if (!field || !matrix || !areaMatrix) throw new Error('Native favorite brawler framing is unresolved');
  const foot = new DOMPoint((field.left + field.right) / 2, field.bottom).matrixTransform(matrix);
  const head = new DOMPoint((field.left + field.right) / 2, field.top).matrixTransform(matrix);
  const left = new DOMPoint(field.left, field.bottom).matrixTransform(matrix), right = new DOMPoint(field.right, field.bottom).matrixTransform(matrix);
  const origin = new DOMPoint(0, 0).matrixTransform(areaMatrix);
  return { id, x: origin.x, y: origin.y, width: Math.hypot(right.x - left.x, right.y - left.y), height: Math.hypot(foot.x - head.x, foot.y - head.y), context: 'profile', animation: 'idle' };
}

export function nativeProfileName(assets: NativeAssets, step: 1 | 2 | 3, candidate: string, error = '') {
  const native = assets.profileControls;
  if (!native) throw new Error('Native name controls have not been loaded');
  const { width, height } = viewport(), root = `change_name_dialog_${step}`;
  const state = assets.state(native, root), header = assets.state(native, 'change_name_window');
  header.hidden.add('change_name_window/title2_txt');
  header.text.set('change_name_window/Title', assets.texts.TID_CHANGE_NAME_TITLE);
  for (const name of ['close_button', 'back_button']) header.actions.set(`change_name_window/${name}`, 'profile');
  state.text.set(root + '/names_not_matching', error);
  state.text.set(root + '/button_continue/txt', step === 3 ? assets.texts.TID_CONFIRM : assets.texts.TID_CONTINUE);
  state.actions.set(root + '/button_continue', 'profile-name-next');
  state.text.set(root + '/village_name', candidate);
  state.text.set(root + '/TID_CONFIRM_CONFIRM', assets.texts.TID_CONFIRM_CONFIRM.replace('<confirmword>', assets.texts.TID_CONFIRM_WORD).replaceAll('\\q', '"'));
  state.text.set(root + '/TID_SETTINGS_PLAYERNAME_CONFIRM_NEW', assets.texts.TID_SETTINGS_PLAYERNAME_CONFIRM_NEW.replaceAll('\\n', '\n'));
  state.hidden.add(root + '/TID_NAMECHANGE_WARNING');
  state.hidden.add(root + '/name_field'); state.hidden.add(root + '/Text');
  const field = child(native, root, step === 3 ? 'Text' : 'name_field'), rect = native.data.texts[field.id];
  const x = width / 2 + field.matrix[4] + rect.left, y = PROFILE_LAYOUT.renameTop + field.matrix[5] + rect.top;
  const input = `<input id="player-name" aria-label="${escape(step === 3 ? assets.texts.TID_CONFIRM_WORD : assets.texts.TID_CHANGE_NAME_TITLE)}" name="name" maxlength="${PROFILE_POLICY.nameLength}" required autocomplete="off" style="left:calc(${x}px * var(--ui-scale));top:calc(${y}px * var(--ui-scale));width:calc(${rect.right - rect.left}px * var(--ui-scale));height:calc(${rect.bottom - rect.top}px * var(--ui-scale))">`;
  return `${assets.backdrop()}${native.renderViewport(width, height, [{ name: 'change_name_window', x: width / 2, y: 0 }], header)}<form id="profile-form">${native.renderViewport(width, height, [{ name: root, x: width / 2, y: PROFILE_LAYOUT.renameTop }], state)}${input}<button type="submit" class="sr-only" tabindex="-1">Continue</button></form>`;
}
