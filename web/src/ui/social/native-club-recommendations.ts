import type { NativeAssets } from '../shell/native-assets';
import { escape } from '../core/icons';
import { leaderboardRowState, LEADERBOARD_SCENE } from './leaderboard-render';
import { buffiesDisplayBounds } from '../progression/buffies-geometry';
import { localSocial, type LocalSocialClub } from '../../platform/social/local-social';
import { localClubMemberRows } from '../../platform/social/local-club-members';

export function nativeClubRecommendations(assets: NativeAssets, clubs: readonly LocalSocialClub[], selected: string | null) {
  const native = assets.leaderboards, selectors = assets.clubSelectors;
  if (!native || !selectors) throw new Error('Club recommendation artwork has not loaded');
  const root = LEADERBOARD_SCENE.club;
  const bounds = buffiesDisplayBounds(native.data, native.data.exports[root]);
  const width = bounds[2] - bounds[0], height = bounds[3] - bounds[1];
  const stride = Math.ceil(height), top = LEADERBOARD_SCENE.rowTop;
  const items = clubs.map((club, ordinal) => {
    const members = localClubMemberRows(club, selected === club.id ? localSocial.currentPlayer() : undefined);
    const badge = selectors.data.badges.find(row => row.name === club.badge) ?? selectors.data.badges[ordinal % selectors.data.badges.length];
    const state = leaderboardRowState(native, assets.texts, { kind: 'club', key: club.id, ordinal, self: selected === club.id, score: members.reduce((sum, member) => sum + member.trophies, 0),
      club: { name: club.name, members: members.length, icon: badge.name } }, { icon: () => selectors.native.fragment(badge.export) });
    if (club.family === true) state.hidden!.delete(root + '/icon_family_friendly');
    const active = members.filter(member => member.status !== 'offline').length;
    const tid = active === 1 ? 'TID_CLAN_ENTRY_ACTIVE_MEMBER' : 'TID_CLAN_ENTRY_ACTIVE_MEMBERS';
    if (!assets.texts[tid]) throw new Error('Club activity localization is missing');
    state.text!.set(root + '/online_txt', assets.texts[tid].replaceAll('<COUNT>', String(active)));
    return `<button type="button" class="native-club-source-row" data-action="club-open:${escape(club.id)}" aria-label="${escape(club.name)}" style="position:absolute;left:calc(50% - ${width / 2}px);top:${top + ordinal * stride}px;width:${width}px;height:${height}px;border:0;padding:0;margin:0;background:none;cursor:pointer;pointer-events:auto">${native.render(width, height, [{ name: root, x: -bounds[0], y: -bounds[1] }], state)}</button>`;
  }).join('');
  const emptyLabel = assets.texts.TID_CLAN_SEARCH_NO_RESULTS;
  if (!emptyLabel) throw new Error('Club empty-list localization is missing');
  const empty = clubs.length ? '' : `<p style="font-size:20px;text-align:center;color:white">${escape(emptyLabel)}</p>`;
  return `<div xmlns="http://www.w3.org/1999/xhtml" data-club-native-list style="position:relative;width:100%;height:100%;overflow:auto;scrollbar-width:none;pointer-events:auto"><div style="position:relative;height:${top + clubs.length * stride}px">${items}${empty}</div></div>`;
}
