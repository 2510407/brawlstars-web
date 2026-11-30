import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData } from '../../../src/game/core/types';
import { NativeUI } from '../../../src/ui/core/native';
import { eventMapPreview, mapPreviewConnection } from '../../../src/ui/lobby/event-map-preview';
import { EVENT_MAP_BUILD } from '../../../src/ui/lobby/event-map-build';
import { leaderboardHeroes, renderLeaderboardHeroes } from '../../../src/ui/social/leaderboard-heroes';
import { nativeFriendRequests } from '../../../src/ui/social/native-friend-requests';
import { UI_CORRECTIONS_BUILD } from '../../../src/ui/lobby/ui-corrections-build';
import type { BattlelogData } from '../../../src/ui/profile/native-battlelog';
import { TRAINING_FOOTER_BUILD } from '../../../src/ui/combat/training-footer-build';
import { SOCIAL_SOURCE_BUILD } from '../../../src/ui/social/social-source-build';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;

test('event previews resolve authored tile and objective sprites for every available map', () => {
  const native = new NativeUI(JSON.parse(readFileSync(new URL(`../../../public${EVENT_MAP_BUILD.path}`, import.meta.url), 'utf8')));
  for (const arena of data.maps) {
    const preview = eventMapPreview(native, data, arena);
    assert.equal(preview.width, arena.rows[0].length, arena.Name);
    assert.equal(preview.height, arena.rows.length, arena.Name);
    assert.ok(preview.markup.includes('event-map-sprite-'), arena.Name);
    assert.ok(!preview.markup.includes('undefined'), arena.Name);
    assert.equal(preview.spawnCount, arena.GameModeVariation === 'Showdown' ? 10 : 6, arena.Name);
  }
});

test('connected preview tiles preserve exterior and concave corners', () => {
  assert.equal(mapPreviewConnection(['...', '.W.', '...'], 1, 1), 'single');
  assert.equal(mapPreviewConnection(['WWW', 'WWW', 'WWW'], 1, 1), 'mid');
  assert.equal(mapPreviewConnection(['...', 'WWW', 'WWW'], 1, 1), 'top');
  assert.equal(mapPreviewConnection(['.WW', 'WWW', 'WWW'], 1, 1), 'c1');
  assert.equal(mapPreviewConnection(['W.W', 'WWW', 'WWW'], 1, 1), 'top');
  assert.equal(mapPreviewConnection(['.W.', '.W.', '...'], 1, 1), 'botend');
  assert.equal(mapPreviewConnection(['...', '.W.', '.W.'], 1, 1), 'topend');
});

test('the leaderboard roster includes all playable characters once in native rarity order', () => {
  const roster = leaderboardHeroes(data.roster);
  assert.equal(roster.length, data.roster.filter(row => row.character.Disabled !== 'true').length);
  assert.equal(new Set(roster.map(row => row.character.Name)).size, roster.length);
  assert.equal(roster[0].id, 'shelly');
  for (let i = 1; i < roster.length; i++) assert.ok((roster[i].rarityIndex ?? 0) >= (roster[i - 1].rarityIndex ?? 0));
});

test('native leaderboard portraits and request buttons render without changing their source graph', () => {
  const graph = JSON.parse(readFileSync(new URL(`../../../public${UI_CORRECTIONS_BUILD.path}`, import.meta.url), 'utf8'));
  const native = new NativeUI(graph), before = JSON.stringify(graph);
  const battlelog = JSON.parse(readFileSync(new URL('../../../public/assets/native/battlelog/data.json', import.meta.url), 'utf8')) as BattlelogData;
  const grid = renderLeaderboardHeroes(native, data.roster, battlelog.portraits, data.roster[0].character.Name, 370, 1);
  assert.equal((grid.cards.match(/data-action="leaderboards:hero:/g) ?? []).length, data.roster.length);
  assert.ok(grid.cards.includes('/assets/native/battlelog/portraits/brock.png'));
  assert.ok(!grid.cards.includes('/assets/portraits/brock.png'));
  const players = [{ id: 'incoming', name: 'Incoming', tag: '#TAG', trophies: 123, brawler: 'Shelly', status: 'online' as const, lastSeen: '', friend: false, invited: false }];
  const rowNative = new NativeUI(JSON.parse(readFileSync(new URL(`../../../public${SOCIAL_SOURCE_BUILD.path}`, import.meta.url), 'utf8')));
  const requests = nativeFriendRequests(native, rowNative, [0, 0, 600, 400], players, (text, size) => text.length * size / 2);
  assert.ok(requests.includes('data-action="friend-accept:incoming"'));
  assert.ok(requests.includes('data-action="friend-reject:incoming"'));
  assert.ok(requests.includes('data-native-path="skin_checkmark"'));
  assert.ok(!requests.includes('undefined'));
  assert.equal(JSON.stringify(graph), before);
});

// This footer was previously absent from the downloadable runtime inventory.
test('the published Training footer contains the original Quit control and artwork', () => {
  const graph = JSON.parse(readFileSync(new URL(`../../../public${TRAINING_FOOTER_BUILD.path}`, import.meta.url), 'utf8'));
  const native = new NativeUI(graph);
  assert.equal(graph.source.sourceSha256, TRAINING_FOOTER_BUILD.sourceSha256);
  assert.equal(native.findPath('ingame_bottom_right/quit/TID_QUIT'), 23903);
  for (const shape of Object.keys(graph.shapes)) assert.ok(graph.sprites[shape], shape);
  assert.ok(native.fragment('ingame_bottom_right').includes('data-native-path="ingame_bottom_right/quit"'));
});
