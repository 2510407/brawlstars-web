import type { NativeAssets } from '../shell/native-assets';
import type { NativeState } from '../core/native';
import { localSocial, type LocalSocialClub } from '../../platform/social/local-social';
import { localClubMemberRows } from '../../platform/social/local-club-members';
import { buffiesDisplayBounds } from '../progression/buffies-geometry';
import { escape } from '../core/icons';

const INFO = 'band_info', ROW = 'leaderboard_bandplayer_item', TITLES = 'club_members_titles';
const roleKeys: Record<string, string> = { President: 'LEADER', 'Vice president': 'CO_LEADER', Senior: 'ELDER', Member: 'MEMBER' };

export function nativeClubInfo(assets: NativeAssets, club: LocalSocialClub, joined: boolean, width: number, height: number) {
  const native = assets.clubCurrent, selectors = assets.clubSelectors;
  if (!native || !selectors) throw new Error('Club detail artwork has not loaded');
  const state: ReturnType<NativeAssets['state']> & NativeState = assets.state(native, INFO), p = INFO + '/';
  const t = (key: string) => {
    if (!assets.texts[key]) throw new Error(`Club localization is missing: ${key}`);
    return assets.texts[key].replaceAll('\\n', '\n');
  };
  for (const name of ['edit_button', 'search_button', 'invite', 'button_share', 'button_more', 'band_name_button', 'desc_button', 'club_management_tabs', 'tab1', 'tab3']) state.hidden.add(p + name);
  if (joined) state.actions.set(p + 'mail_button', 'club-chat'); else state.hidden.add(p + 'mail_button');
  const members = localClubMemberRows(club, joined ? localSocial.currentPlayer() : undefined);
  state.text.set(p + 'band_name_txt', club.name);
  state.text.set(p + 'desc_txt', club.description || t('TID_CLAN_INFO_NO_DESCRIPTION'));
  state.text.set(p + 'band_trophies/txt', String(members.reduce((sum, member) => sum + member.trophies, 0)));
  state.text.set(p + 'required_trophies_txt', t('TID_CLAN_INFO_MIN_TROPHIES'));
  state.text.set(p + 'required_trophies/txt', String(club.minimumTrophies ?? 0));
  state.text.set(p + 'type_stat/label_txt', t('TID_CLAN_INFO_TYPE'));
  state.text.set(p + 'type_stat/value_txt', t(club.type === 'Open' ? 'TID_ALLIANCE_TYPE_OPEN' : club.type === 'Closed' ? 'TID_ALLIANCE_TYPE_CLOSED' : 'TID_ALLIANCE_TYPE_INVITE_ONLY'));
  state.text.set(p + 'tag_stat/label_txt', t('TID_CLAN_INFO_TAG'));
  state.text.set(p + 'tag_stat/value_txt', club.tag);
  state.text.set(p + 'family_friendly_txt', t('TID_FAMILY_FRIENDLY'));
  if (!club.family) for (const name of ['fmaily_friendly_bg', 'icon_family_friendly', 'family_friendly_txt']) state.hidden.add(p + name);
  state.text.set(p + 'members_stat/label_txt', t('TID_CLAN_INFO_MEMBERS'));
  state.text.set(p + 'members_stat/value_txt', `${members.length}/${club.capacity}`);
  const button = joined ? 'leave_button' : club.type === 'Open' && club.members < club.capacity ? 'join_button' : club.type !== 'Closed' ? 'request_join_button' : null;
  for (const name of ['join_button', 'leave_button', 'request_join_button']) if (name !== button) state.hidden.add(p + name);
  if (button) {
    state.text.set(p + button + '/txt', t(button === 'join_button' ? 'TID_CLAN_INFO_JOIN' : button === 'leave_button' ? 'TID_CLAN_INFO_LEAVE' : 'TID_CLAN_INFO_REQUEST_JOIN'));
    state.actions.set(p + button, joined ? 'club-leave' : `${button === 'join_button' ? 'club-join' : 'club-request'}:${club.id}`);
    if (button === 'request_join_button' && localSocial.hasRequestedClubInvite(club.id)) {
      state.text.set(p + button + '/txt', t('TID_JOIN_REQUEST_PENDING'));
      state.actions.delete(p + button);
    }
  }
  state.fragments = new Map();
  const badge = selectors.data.badges.find(row => row.name === club.badge) ?? selectors.data.badges[0];
  state.fragments.set(p + 'badge_ph', selectors.native.fragment(badge.export));
  const scroll = native.data.texts[native.findPath(p + 'scroll_area')!];
  const areaWidth = scroll.right - scroll.left, areaHeight = Math.max(0, scroll.bottom - scroll.top + height - 576);
  const bounds = buffiesDisplayBounds(native.data, native.data.exports[ROW]);
  const rowWidth = bounds[2] - bounds[0], rowHeight = bounds[3] - bounds[1];
  const pitch = 61.44;
  const rowTop = 48;
  const rows = members.map((member, ordinal) => {
    const s = assets.state(native, ROW), r = ROW + '/'; s.frames.set(ROW, 'player_ranks');
    s.frames.set(r + 'bg', joined && member.id === 'local-player' ? 0 : ordinal % 2 ? 2 : 1);
    s.text.set(r + 'order_txt', String(ordinal + 1)); s.text.set(r + 'player_name_txt', member.name);
    s.text.set(r + 'clan_role_txt', t('TID_ALLIANCE_ROLE_' + (roleKeys[member.role] ?? 'MEMBER')));
    s.text.set(r + 'trophies/trophies_txt', String(member.trophies));
    s.text.set(r + 'online_status_txt', member.status === 'online' ? t('TID_CLAN_MEMBER_ONLINE_STATUS_2') : t('TID_CLAN_MEMBER_ONLINE_STATUS_OFFLINE_HOURS').replace('<HOURS>', member.status === 'away' ? '1' : String(2 + ordinal % 22)));
    s.hidden.add(r + 'spectate_icon'); s.hidden.add(r + 'player_icon/legendary_lvl_txt');
    s.frames.set(r + 'rank_icon', ['bronze', 'silver', 'gold', 'diamond', 'mythic', 'legendary', 'masters'][ordinal % 7]);
    s.images.set(r + 'player_icon/thumbnail_ph', { href: '/assets/native/profile/avatar.png', x: -50, y: -50, width: 101, height: 101 });
    return `<div data-club-member="${escape(member.id)}" style="position:absolute;left:calc(50% - ${rowWidth / 2}px);top:${rowTop + ordinal * pitch}px;width:${rowWidth}px;height:${rowHeight}px">${native.render(rowWidth, rowHeight, [{ name: ROW, x: -bounds[0], y: -bounds[1] }], s)}</div>`;
  }).join('');
  const headers = assets.state(native, TITLES);
  for (const [name, key] of [['trophies_title_txt', 'TROPHIES'], ['power_league_rank_title_txt', 'POWER_LEAGUE_RANK'], ['last_online_title_txt', 'LAST_ONLINE'], ['member_name_title_txt', 'NAME']]) headers.text.set(TITLES + '/' + name, t('TID_CLUB_INFO_COLUMN_' + key));
  state.fragments.set(p + 'scroll_area', `<foreignObject x="${scroll.left}" y="${scroll.top}" width="${areaWidth}" height="${areaHeight}"><div xmlns="http://www.w3.org/1999/xhtml" data-club-member-list style="position:relative;width:100%;height:100%;overflow:auto;scrollbar-width:none;pointer-events:auto"><div style="position:relative;height:${rowTop + members.length * pitch}px">${native.render(areaWidth, 48, [{ name: TITLES, x: areaWidth / 2, y: 36 }], headers)}${rows}</div></div></foreignObject>`);
  return native.renderViewport(width, height, [{ name: INFO, x: width / 2, y: 0 }], state);
}
