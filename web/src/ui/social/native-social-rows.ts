import type { NativeUI, NativeState } from '../core/native';
import type { LocalSocialPlayer } from '../../platform/social/local-social';
import { escape } from '../core/icons';

const AVATAR = { href: '/assets/native/profile/avatar.png', x: -50, y: -50, width: 101, height: 101 };

export function nativeSocialRows(native: NativeUI, players: LocalSocialPlayer[], mode: 'friends' | 'online' | 'recent' | 'team', texts: Record<string, string>) {
  let top = 0;
  const rows = players.map((player, index) => {
    const online = mode === 'team' || mode === 'online';
    const root = online ? 'friend_online_entry' : 'leaderboard_friend_item';
    const bounds = native.sourceBounds(native.data.exports[root]);
    const width = bounds[2] - bounds[0], height = bounds[3] - bounds[1];
    const state: NativeState = { text: new Map(), frames: new Map(), hidden: new Set(), images: new Map(), actions: new Map(), textVerticalCenters: new Map() };
    const nodes = native.describe(root, 8);
    for (const node of nodes) {
      const leaf = node.path.split('/').at(-1)!;
      if (['friend_picture', 'real_name', 'real_name_txt', 'clan_name_txt', 'icon_gamecenter', 'icon_scid', 'icon_line', 'icon_kakao', 'icon_fb', 'spectate_icon', 'game_mode_icon_ph', 'tickets', 'type', 'icon_friend', 'icon_band', 'rank_icon', 'icon_brawler', 'collab_icon_friend', 'looking_txt', 'looking_icon', 'wins', 'icon_teamleader', 'legendary_lvl_txt'].includes(leaf)) state.hidden!.add(node.path);
    }
    state.images!.set(`${root}/player_icon/thumbnail_ph`, AVATAR);
    if (online) {
      state.frames!.set(root, 'player_menus');
      state.frames!.set(`${root}/button_teamup`, player.invited ? 'joining' : 'active');
      state.text!.set(`${root}/name_txt`, player.name);
      state.text!.set(`${root}/trophy_txt`, String(player.trophies));
      state.hidden!.add(`${root}/status`);
      state.text!.set(`${root}/button_teamup/action_txt`, texts.TID_BUTTON_INVITE);
      const button = native.data.clips[native.data.exports.friend_online_entry].children[
        native.data.clips[native.data.exports.friend_online_entry].names.indexOf('button_teamup')
      ];
      const clip = native.data.clips[button];
      const elements = clip.frames[clip.labels.active];
      const [background, label] = elements;
      const backgroundBounds = native.sourceBounds(clip.children[background[0]]);
      const backgroundMatrix = native.data.matrices[background[1]];
      const labelMatrix = native.data.matrices[label[1]];
      const buttonCenter = (backgroundBounds[1] + backgroundBounds[3]) / 2 * backgroundMatrix[3] + backgroundMatrix[5];
      state.textVerticalCenters!.set(`${root}/button_teamup/action_txt`, (buttonCenter - labelMatrix[5]) / labelMatrix[3]);
      state.actions!.set(`${root}/button_teamup`, `${mode === 'team' ? 'team' : 'friend'}-invite:${player.id}`);
    } else {
      state.text!.set(`${root}/player_name_txt`, player.name);
      state.text!.set(`${root}/trophies/trophies_txt`, String(player.trophies));
      state.hidden!.add(`${root}/order_txt`);
      state.frames!.set(`${root}/bg`, index % 2 ? 2 : 1);
      if (mode === 'recent' && !player.friend) state.actions!.set(root, `friend-add:${player.id}`);
    }
    const svg = native.render(width, height, [{ name: root, x: -bounds[0], y: -bounds[1] }], state, `social-row-${mode}-${index}-`);
    const result = `<div data-social-player="${escape(player.id)}" style="position:absolute;left:0;top:${top}px;width:${width}px;height:${height}px">${svg}</div>`;
    top += height;
    return result;
  }).join('');
  return { rows, height: top };
}

export function nativeSocialList(native: NativeUI, bounds: [number, number, number, number], players: LocalSocialPlayer[], mode: 'friends' | 'online' | 'recent' | 'team', texts: Record<string, string>) {
  const [left, top, right, bottom] = bounds;
  const width = right - left, height = bottom - top;
  const content = nativeSocialRows(native, players, mode, texts);
  return `<foreignObject x="${left}" y="${top}" width="${width}" height="${height}" style="pointer-events:auto"><div xmlns="http://www.w3.org/1999/xhtml" role="list" aria-label="${mode}" style="width:100%;height:100%;overflow:auto;scrollbar-width:none"><div style="position:relative;min-height:${content.height}px">${content.rows}</div></div></foreignObject>`;
}
