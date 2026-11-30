import { nativeFriendRequests } from '../social/native-friend-requests';
import { type ProfileStore, type SocialPreferences } from '../../platform/profile/profile';
import { escape } from '../core/icons';
import { NativeAssets, viewport } from './native-assets';
import { nativeHeader } from '../core/native-screens';
import type { NativeUI } from '../core/native';
import { nativeSocialList } from '../social/native-social-rows';
import { localSocial } from '../../platform/social/local-social';

export const NAVIGATION_LAYOUT = { friendInputLength: 32, teamInputLength: 15 } as const;
export type NavigationKind = 'menu' | 'team';
const MENU = 'mainscreen_hud_right/hamburger_menu';
const MENU_ITEMS = [
  ['ani_settings/button_settings', 'TID_BUTTON_SETTINGS', 'settings'],
  ['ani_battlelog/button_battlelog', 'TID_BUTTON_BATTLELOG', 'history'],
  ['ani_leaderboard/button_leaderboard', 'TID_BUTTON_LEADERBOARD', 'leaderboards'],
  ['ani_brawltv/button_brawltv', 'TID_BUTTON_BRAWLTV', 'navigation-unavailable:brawltv'],
  ['ani_inbox/button_inbox', 'TID_BUTTON_INBOX', 'navigation-unavailable:inbox'],
  ['ani_party_mode/button_party_mode', 'TID_BUTTON_PARTY_MODE', 'friendly'],
  ['ani_map_editor/button_map_editor', 'TID_BUTTON_MAP_EDITOR', 'mapmaker'],
  ['ani_faq/button_faq', 'TID_FAQ_BUTTON', 'navigation-unavailable:support'],
  ['ani_scid/button_scid', 'TID_BUTTON_SCID', 'navigation-unavailable:scid'],
] as const;
export type FriendsTab = 1 | 2 | 3;
export const navigationText = (assets: NativeAssets, key: string) => {
  const value = assets.texts[key];
  if (value === undefined) throw new Error(`Navigation localization is missing: ${key}`);
  return value.replaceAll('\\n', '\n');
};
const navigation = (assets: NativeAssets) => {
  if (!assets.navigation) throw new Error('Native navigation assets have not loaded');
  return assets.navigation;
};

export function navigationTimeline(assets: NativeAssets, kind: NavigationKind) {
  const native = kind === 'menu' ? assets.ui : navigation(assets);
  const root = kind === 'menu' ? 'mainscreen_hud_right' : 'team_up_popup';
  const path = kind === 'menu' ? MENU : root;
  const node = native.describe(root, 1).find(entry => entry.path === path);
  if (!node) throw new Error(`Navigation timeline is missing: ${path}`);
  const clip = native.data.clips[node.id];
  if (clip.labels.appear !== 0 || !clip.labels.disappear || clip.fps <= 0) throw new Error(`Navigation timeline is invalid: ${path}`);
  return { appear: clip.labels.appear, open: clip.labels.disappear - 1, disappear: clip.labels.disappear, end: clip.frames.length - 1, fps: clip.fps };
}

export function nativeLobbyMenu(assets: NativeAssets, frame = navigationTimeline(assets, 'menu').open) {
  const { width, height } = viewport(), native = assets.ui;
  const state = assets.state(native, 'mainscreen_hud_right');
  for (const entry of native.describe('mainscreen_hud_right', 1)) if (entry.path !== 'mainscreen_hud_right' && entry.path !== MENU) state.hidden.add(entry.path);
  const menu = native.describe('mainscreen_hud_right', 1).find(entry => entry.path === MENU);
  if (!menu) throw new Error('Native lobby menu is missing');
  const disappear = native.data.clips[menu.id].labels.disappear;
  if (disappear === undefined || disappear < 1) throw new Error('Native menu animation boundary is missing');
  state.frames.set(MENU, frame);
  for (const [path, key, action] of MENU_ITEMS) {
    state.actions.set(`${MENU}/${path}`, action);
    state.text.set(`${MENU}/${path}/txt`, navigationText(assets, key));
  }
  state.hidden.add(`${MENU}/ani_scid/button_scid_switch`);
  const toggle = assets.state(native, 'mainscreen_hud_top_right');
  for (const entry of native.describe('mainscreen_hud_top_right', 1)) if (entry.path !== 'mainscreen_hud_top_right' && !entry.path.endsWith('/button_hamburger')) toggle.hidden.add(entry.path);
  toggle.actions.set('mainscreen_hud_top_right/button_hamburger', 'close');
  return native.renderViewport(width, height, [{ name: 'mainscreen_hud_right', x: width, y: height / 2 }], state) + `<div class="native-menu-toggle">${native.renderViewport(width, height, [{ name: 'mainscreen_hud_top_right', x: width, y: 0 }], toggle)}</div>`;
}

export function nativeFriends(assets: NativeAssets, store: ProfileStore, tab: FriendsTab) {
  const native = navigation(assets), root = 'friends_info', { width, height } = viewport();
  const state = { ...assets.state(native, root), fragments: new Map<string, string>() }, p = root + '/';
  for (const name of ['bg', 'bg_input_field_playerid', 'button_new_friend_id', 'txt_add_friend_button', 'button_player_id', 'button_info', 'button_invite_friend', 'button_my_qr', 'button_kakao_connect', 'button_fb_connect', 'txt_option_or', 'txt_input_field_playerid', 'txt_input_field_playerid_default', 'txt_playerid_you', 'txt_your_player_id', 'header_txt', 'button_sort', 'invite']) state.hidden.add(p + name);
  state.text.set(p + 'txt_player_name_you', store.value.name);
  state.text.set(p + 'button_add_friends/txt', navigationText(assets, 'TID_FRIENDS_ADD_FRIENDS'));
  state.actions.set(p + 'button_add_friends', 'friend-add');
  state.text.set(p + 'friends_txt', navigationText(assets, tab === 1 ? 'TID_FRIENDS_TITLE_1_NO_COUNT' : `TID_FRIENDS_TITLE_${tab}`));
  const players = tab === 1 ? localSocial.friends() : tab === 2 ? localSocial.onlineFriends() : localSocial.friendRequests();
  state.text.set(p + 'no_friends_txt', players.length ? '' : navigationText(assets, tab === 1 ? 'TID_PAGE_FRIENDS_NO_FRIENDS_NO_LOGIN' : `TID_FRIENDS_NO_ENTRIES_TAB_${tab}`));
  for (const n of [1, 2, 3] as const) {
    state.text.set(p + `tab${n}/txt`, navigationText(assets, `TID_FRIENDS_TAB_${n}`));
    state.actions.set(p + `tab${n}`, `friends-tab:${n}`);
    state.frames.set(p + `tab${n}`, n === tab ? 1 : 0);
  }
  const avatar = assets.profileData?.avatar;
  if (avatar) state.images.set(p + 'player_image_ph', { href: avatar.path, x: avatar.offset[0], y: avatar.offset[1], width: avatar.size[0], height: avatar.size[1] });
  else state.hidden.add(p + 'player_image_ph');
  const listId = native.findPath(p + 'scroll_area');
  if (players.length && listId !== undefined) {
    const field = native.data.texts[listId];
    if (!field) throw new Error('Native friends list bounds are missing');
    state.fragments.set(p + 'scroll_area', tab === 3 ? nativeFriendRequests(assets.interfaceCorrections!, assets.socialRows!, [field.left, field.top, field.right, field.bottom], players) : nativeSocialList(assets.socialRows!, [field.left, field.top, field.right, field.bottom], players, tab === 1 ? 'friends' : 'online', assets.texts));
  } else state.hidden.add(p + 'scroll_area');
  return assets.backdrop() + nativeHeader(assets, navigationText(assets, 'TID_PAGE_FRIENDS_TITLE')) + native.renderViewport(width, height, [{ name: root, x: width / 2, y: 0 }], state);
}

export function nativeTeam(assets: NativeAssets, frame = navigationTimeline(assets, 'team').open, join = false) {
  const native = navigation(assets), root = 'team_up_popup', { width, height } = viewport(), state = { ...assets.state(native, root), fragments: new Map<string, string>() }, p = root + '/drawer/';
  state.frames.set(root, frame);
  state.text.set(p + 'TID_TEAM_UP_TITLE', navigationText(assets, 'TID_TEAM_UP_TITLE'));
  state.text.set(p + 'tab_team/txt', navigationText(assets, 'TID_TEAM_UP_TITLE'));
  state.hidden.add(p + 'tab_team/notification');
  state.actions.set(p + 'chat_tab_container/button_close', 'close');
  state.actions.set(root + '/overlay_bg', 'close'); state.actions.set(p + 'button_settings', 'social-settings');
  for (const [node, key, action] of [['button_create', 'TID_TEAMUP_CREATE_BUTTON', 'team-create-unavailable'], ['button_join', 'TID_TEAMUP_JOIN_BUTTON', 'team-join-options'], ['button_share', 'TID_TEAMUP_SHARE_BUTTON', 'team-share-unavailable'], ['button_quick_join', 'TID_TEAMUP_QUICK_JOIN_BUTTON', 'team-create-unavailable']] as const) {
    state.text.set(p + `team_menu/${node}/action_txt`, navigationText(assets, key));
    if (node === 'button_create' || node === 'button_join') state.actions.set(p + `team_menu/${node}`, action);
    state.frames.set(p + `team_menu/${node}`, node === 'button_share' || node === 'button_quick_join' ? 'inactive' : 'active');
  }
  const bubble = p + 'team_menu/join_bubble';
  if (!join) state.hidden.add(bubble);
  else {
    state.frames.set(bubble, 'ani_idle');
    state.text.set(bubble + '/bubble/title_txt', navigationText(assets, 'TID_TEAMUP_JOIN_TEAM_TITLE'));
    state.text.set(bubble + '/bubble/button_teamcode/txt', navigationText(assets, 'TID_TEAMUP_JOIN_WITH_CODE_BUTTON'));
    state.text.set(bubble + '/bubble/button_scanqr/txt', navigationText(assets, 'TID_TEAMUP_JOIN_WITH_QR_BUTTON'));
    state.actions.set(bubble + '/bubble/button_teamcode', 'team-code');
    state.actions.set(bubble + '/bubble/button_scanqr', 'team-qr-unavailable');
  }
  const teamFriends = localSocial.onlineFriends();
  const divider = assets.state(native, 'teams_divider');
  divider.text.set('teams_divider/txt', teamFriends.length ? navigationText(assets, 'TID_ONLINE_FRIENDS_POPUP_TITLE') : navigationText(assets, 'TID_ONLINE_FRIENDS_POPUP_NO_ONLINE_FRIENDS'));
  divider.actions.set('teams_divider/friends_button', 'friends');
  const friendViewportPath = p + 'scroll_area_container/scroll_area';
  const friendViewportId = native.findPath(friendViewportPath);
  if (teamFriends.length && friendViewportId !== undefined) {
    const bounds = native.data.texts[friendViewportId];
    if (!bounds) throw new Error('Native team friends list bounds are missing');
    const dividerBounds = native.sourceBounds(native.data.exports.teams_divider);
    const rowTop = bounds.top + dividerBounds[3] - dividerBounds[1];
    state.fragments = new Map([[friendViewportPath, nativeSocialList(assets.socialRows!, [bounds.left, rowTop, bounds.right, bounds.bottom], teamFriends, 'team', assets.texts)]]);
  } else state.hidden.add(friendViewportPath);
  const placement = childPlacement(native, root, ['drawer', 'scroll_area_container', 'scroll_area']);
  const clip = native.data.clips[native.data.exports[root]], drawerIndex = clip.names.indexOf('drawer');
  const element = clip.frames[frame].find(entry => entry[0] === drawerIndex);
  if (!element) throw new Error('Native team drawer frame is missing');
  const m = native.data.matrices[element[1]], first = native.data.matrices[clip.frames[0].find(entry => entry[0] === drawerIndex)![1]];
  const rect = native.data.texts[placement.id];
  return native.renderViewport(width, height, [{ name: root, x: width, y: height / 2 }], state) + native.renderViewport(width, height, [{ name: 'teams_divider', x: width + placement.matrix[4] + m[4] - first[4] + (rect.left + rect.right) / 2, y: height / 2 + placement.matrix[5] + m[5] - first[5] + rect.top }], divider);
}

export function nativeSocialSettings(assets: NativeAssets, prefs: SocialPreferences) {
  const native = navigation(assets), root = 'popup_notification_settings', { width, height } = viewport(), state = assets.state(native, root), p = root + '/';
  state.text.set(p + 'title_txt', navigationText(assets, 'TID_NOTIFICATION_SETTINGS_TITLE'));
  state.actions.set(p + 'close_button', 'close'); state.hidden.add(p + 'button_cancel');
  state.text.set(p + 'confirm_button/txt', navigationText(assets, 'TID_NOTIFICATION_SETTINGS_BUTTON_CONFIRM'));
  state.actions.set(p + 'confirm_button', 'social-confirm');
  for (const [node, key] of [['button_allow_friend_requests', 'blockFriendRequests'], ['button_mute_chat', 'muteChat']] as const) {
    state.actions.set(p + node, `social-toggle:${key}`); state.frames.set(p + node, prefs[key] ? 'active' : 'inactive');
    state.text.set(p + node + '/text_on', navigationText(assets, 'TID_SETTINGS_ON'));
    state.text.set(p + node + '/text_off', navigationText(assets, 'TID_SETTINGS_OFF'));
  }
  for (const [node, key, tid] of [['mute_friends', 'muteFriends', 'TID_NOTIFICATION_SETTINGS_MUTE_FRIENDS'], ['mute_wins', 'muteRecent', 'TID_NOTIFICATION_SETTINGS_MUTE_GOOD_RANDOMS']] as const) {
    for (const n of [1, 2, 3] as const) {
      state.text.set(p + `${node}/option${n}/txt`, navigationText(assets, `${tid}_OPTION_${n}`));
      state.actions.set(p + `${node}/option${n}`, `social-choice:${key}:${n - 1}`);
      state.frames.set(p + `${node}/option${n}`, prefs[key] === n - 1 ? 'active' : 'inactive');
    }
  }
  state.text.set(p + 'mute_chat_txt', navigationText(assets, 'TID_NOTIFICATION_SETTINGS_MUTE_TEXT_CHAT'));
  state.text.set(p + 'reset_info_txt', '');
  const b = native.sourceBounds(native.data.exports[root]);
  return native.renderViewport(width, height, [{ name: root, x: width / 2 - (b[0] + b[2]) / 2, y: height / 2 - (b[1] + b[3]) / 2 }], state);
}

function childPlacement(native: NativeUI, root: string, route: string[]) {
  let id = native.data.exports[root], matrix = [1, 0, 0, 1, 0, 0];
  for (const name of route) {
    const clip = native.data.clips[id], child = clip.names.indexOf(name), element = clip.frames[0].find(e => e[0] === child);
    if (!element) throw new Error(`Navigation field is missing: ${root}/${route.join('/')}`);
    const c = native.data.matrices[element[1]], p = matrix;
    matrix = [p[0] * c[0] + p[2] * c[1], p[1] * c[0] + p[3] * c[1], p[0] * c[2] + p[2] * c[3], p[1] * c[2] + p[3] * c[3], p[0] * c[4] + p[2] * c[5] + p[4], p[1] * c[4] + p[3] * c[5] + p[5]];
    id = clip.children[child];
  }
  return { id, matrix };
}

export function nativeFriendInput(assets: NativeAssets, value: string, error: string) {
  const native = navigation(assets), root = 'friends_add_with_id', { width, height } = viewport(), state = assets.state(native, root), p = root + '/';
  const bounds = native.sourceBounds(native.data.exports[root]), y = height / 2 - (bounds[1] + bounds[3]) / 2;
  state.actions.set(p + 'close_button', 'close'); state.actions.set(p + 'add_friend_button', 'friend-submit');
  state.text.set(p + 'text', navigationText(assets, 'TID_ENTER_PLAYER_ID_TEXT'));
  state.text.set(p + 'error', error);
  state.hidden.add(p + (error ? 'text' : 'error')); state.hidden.add(p + 'TID_YOUR_PLAYER_ID_HANDLE');
  state.hidden.add(p + 'team_code/text');
  const field = childPlacement(native, root, ['team_code', 'text']), rect = native.data.texts[field.id];
  const x = width / 2 + field.matrix[4] + rect.left, top = y + field.matrix[5] + rect.top;
  const input = `<input id="friend-id" aria-label="${escape(navigationText(assets, 'TID_ADD_WITH_PLAYER_ID'))}" value="${escape(value)}" maxlength="${NAVIGATION_LAYOUT.friendInputLength}" autocomplete="off" autocapitalize="characters" spellcheck="false" style="left:calc(${x}px * var(--ui-scale));top:calc(${top}px * var(--ui-scale));width:calc(${rect.right - rect.left}px * var(--ui-scale));height:calc(${rect.bottom - rect.top}px * var(--ui-scale));font-size:calc(${rect.font_size}px * var(--ui-scale))">`;
  return native.renderViewport(width, height, [{ name: root, x: width / 2, y }], state) + `<form id="friend-form">${input}<button type="submit" class="sr-only" tabindex="-1">${escape(navigationText(assets, 'TID_ADD_FRIEND'))}</button></form>`;
}

export function nativeTeamCode(assets: NativeAssets, value: string, status: string) {
  const native = navigation(assets), root = 'gameroom_joincode_popup', { width, height } = viewport(), state = assets.state(native, root), p = root + '/';
  const bounds = native.sourceBounds(native.data.exports[root]), x = width / 2 - (bounds[0] + bounds[2]) / 2, y = height / 2 - (bounds[1] + bounds[3]) / 2;
  state.text.set(p + 'popup/title_txt', navigationText(assets, 'TID_TEAM_SEARCH_POPUP_TITLE'));
  state.text.set(p + 'join_button/txt', navigationText(assets, 'TID_TEAM_SEARCH_POPUP_SEARCH'));
  state.actions.set(p + 'join_button', 'team-code-submit'); state.actions.set(p + 'popup/close_button', 'close');
  state.hidden.add(p + 'popup/back_button'); state.hidden.add(p + 'team_code_input/text');
  const field = childPlacement(native, root, ['team_code_input', 'text']), rect = native.data.texts[field.id];
  const input = `<input id="team-code" aria-label="${escape(navigationText(assets, 'TID_TEAM_SEARCH_POPUP_TITLE'))}" value="${escape(value)}" placeholder="${escape(navigationText(assets, 'TID_TEAM_JOIN_ROOM_CODE'))}" maxlength="${NAVIGATION_LAYOUT.teamInputLength}" autocomplete="off" autocapitalize="characters" spellcheck="false" style="left:calc(${x + field.matrix[4] + rect.left}px * var(--ui-scale));top:calc(${y + field.matrix[5] + rect.top}px * var(--ui-scale));width:calc(${rect.right - rect.left}px * var(--ui-scale));height:calc(${rect.bottom - rect.top}px * var(--ui-scale));font-size:calc(${rect.font_size}px * var(--ui-scale))">`;
  return native.renderViewport(width, height, [{ name: root, x, y }], state) + `<form id="team-code-form">${input}<button type="submit" class="sr-only" tabindex="-1">${escape(navigationText(assets, 'TID_TEAM_SEARCH_POPUP_SEARCH'))}</button></form>${status ? `<output class="native-code-status" role="status">${escape(status)}</output>` : ''}`;
}
