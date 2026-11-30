import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { confirmSocialPreferences, socialPreferences, SOCIAL_POLICY } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/navigation/ui.json', import.meta.url), 'utf8')) as NativeData;
test('navigation extraction retains original tabs, popup fields and switch states', () => {
  const native = new NativeUI(graph);
  assert.equal(Object.keys(graph.exports).length, 19);
  const friends = native.describe('friends_info', 3);
  for (const name of ['tab1', 'tab2', 'tab3', 'no_friends_txt', 'friends_txt', 'button_add_friends']) assert.ok(friends.some(node => node.path === `friends_info/${name}`));
  const input = native.describe('friends_add_with_id', 3).find(node => node.path === 'friends_add_with_id/team_code/text');
  assert.ok(input && graph.texts[input.id]);
  const team = graph.clips[graph.exports.team_up_popup];
  assert.deepEqual(team.labels, { appear: 0, sfx_menu_slide_in: 1, disappear: 13, sfx_menu_slide_out: 14 });
  assert.equal(team.frames.length, 26);
  const settings = native.describe('popup_notification_settings', 2);
  for (const name of ['mute_friends', 'mute_wins', 'button_allow_friend_requests', 'button_mute_chat', 'confirm_button']) assert.ok(settings.some(node => node.path === `popup_notification_settings/${name}`));
});
test('social preferences reject coerced booleans and invalid source radio indices', () => {
  assert.deepEqual(socialPreferences(null), { blockFriendRequests: false, muteChat: false, muteFriends: -1, muteRecent: -1, friendsMutedUntil: 0, recentMutedUntil: 0 });
  assert.deepEqual(socialPreferences({ blockFriendRequests: 'true', muteChat: 1, muteFriends: '1', muteRecent: 3 }), socialPreferences(null));
  assert.deepEqual(socialPreferences({ blockFriendRequests: true, muteChat: true, muteFriends: 2, muteRecent: 0, friendsMutedUntil: 100, recentMutedUntil: 200 }, 50), { blockFriendRequests: true, muteChat: true, muteFriends: 2, muteRecent: 0, friendsMutedUntil: 100, recentMutedUntil: 200 });
});
test('local mute deadlines start on confirmation, survive unchanged confirmation and expire', () => {
  const draft = { ...socialPreferences(null), muteFriends: 0 as const, muteRecent: 2 as const };
  const prefs = confirmSocialPreferences(draft, null, 1000);
  assert.equal(prefs.friendsMutedUntil, 1000 + SOCIAL_POLICY.muteDurationsMs[0]);
  assert.equal(prefs.recentMutedUntil, 1000 + SOCIAL_POLICY.muteDurationsMs[2]);
  assert.deepEqual(confirmSocialPreferences(prefs, prefs, 2000), prefs);
  assert.equal(socialPreferences(prefs, prefs.friendsMutedUntil).muteFriends, -1);
  assert.equal(socialPreferences(prefs, prefs.friendsMutedUntil).muteRecent, 2);
  assert.equal(confirmSocialPreferences({ ...prefs, muteRecent: -1 }, prefs, 2000).recentMutedUntil, 0);
});
