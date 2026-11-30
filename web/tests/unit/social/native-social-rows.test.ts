import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { SOCIAL_SOURCE_BUILD } from '../../../src/ui/social/social-source-build';
import { nativeSocialRows } from '../../../src/ui/social/native-social-rows';
import { leaderboardNode, leaderboardRowState } from '../../../src/ui/social/leaderboard-render';

const source = (path: string) => new NativeUI(JSON.parse(readFileSync(new URL(`../../../public${path}`, import.meta.url), 'utf8')));

test('online rows use source controls, the base game icon, INVITE, and no activity status', () => {
  const native = source(SOCIAL_SOURCE_BUILD.path);
  const player = { id: 'fixture', name: 'Player', tag: '#FIXTURE', trophies: 123, brawler: 'Shelly', status: 'online' as const, lastSeen: 'Playing Gem Grab', friend: true, invited: false };
  const result = nativeSocialRows(native, [player], 'team', { TID_BUTTON_INVITE: 'INVITE' });
  assert.ok(result.rows.includes('data-native-path="friend_online_entry/button_teamup"'));
  assert.ok(result.rows.includes('data-action="team-invite:fixture"'));
  assert.ok(result.rows.includes('INVITE'));
  assert.ok(result.rows.includes('/assets/native/profile/avatar.png'));
  assert.ok(!result.rows.includes('Playing Gem Grab'));
  assert.ok(!result.rows.includes('data-native-path="friend_online_entry/status"'));
  assert.ok(!result.rows.includes('LOCAL FRIENDS'));
});

test('leaderboard avatars stay inside the source thumbnail field', () => {
  const native = source('/assets/native/leaderboards/ui.json');
  const row = { kind: 'player' as const, key: 'fixture', ordinal: 0, self: false, score: 123, totalPrestige: 0, player: { name: 'Player', icon: 'base' } };
  const state = leaderboardRowState(native, {}, row, { measure: text => text.length * 10 });
  const field = leaderboardNode(native, 'leaderboard_player_item', 'player_icon/thumbnail_ph')!;
  const image = state.images!.get(field.path)!;
  const bounds = native.sourceBounds(field.id);
  assert.equal(image.href, '/assets/native/profile/avatar.png');
  assert.ok(image.x >= bounds[0] && image.y >= bounds[1]);
  assert.ok(image.x + image.width <= bounds[2] && image.y + image.height <= bounds[3]);
  assert.ok(!state.fragments!.has('leaderboard_player_item/player_icon'));
});
