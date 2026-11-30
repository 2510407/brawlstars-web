import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import type { GameData, MatchResult } from '../../../src/game/core/types';
import { matchParticipants, readHistoryEntry } from '../../../src/platform/profile/history';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { formatHistoryTime, historyMembers, type BattlelogData } from '../../../src/ui/profile/native-battlelog';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const TEXTS = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;
const RESULT: MatchResult = { victory: true, rank: 1, kills: 2, trophyChange: 8, duration: 125.4, mode: 'GemGrab', team: 0, ranked: true };
const LEGACY = { ...RESULT, brawler: 'shelly', date: '2026-11-23T20:00:00Z' };
const OLD_LEGACY = Object.fromEntries(Object.entries(LEGACY).filter(([key]) => key !== 'ranked'));

test('legacy histories retain their result without inventing missing map or players', () => {
  const entry = readHistoryEntry(OLD_LEGACY)!;
  assert.deepEqual(entry, LEGACY);
  assert.deepEqual(historyMembers(entry), [{ id: 0, brawler: 'shelly' }]);
  assert.equal(readHistoryEntry({ ...LEGACY, duration: Infinity }), null);
  assert.equal(readHistoryEntry({ ...LEGACY, date: 'invalid' }), null);
});

test('participant snapshots are independent of mutable fighters; corrupt snapshots are discarded whole', () => {
  const match = new Match(DATA, DATA.maps.find(map => map.GameModeVariation === 'GemGrab')!, 'shelly', 'Normal', 42, 'Ritmada');
  const participants = matchParticipants(match.fighters, 120);
  const entry = readHistoryEntry({ ...LEGACY, arena: match.arena.Name, participants })!;
  match.player.name = 'Changed'; match.player.kills = 99;
  assert.equal(entry.participants![0].name, 'Ritmada');
  assert.equal(entry.participants![0].kills, 0);
  assert.equal(entry.participants![0].trophies, 120);
  assert.equal(entry.participants![1].trophies, undefined);
  const invalid = participants.map(member => ({ ...member })); invalid[1].id = invalid[0].id;
  assert.deepEqual(readHistoryEntry({ ...LEGACY, arena: match.arena.Name, participants: invalid }), LEGACY);
  assert.deepEqual(readHistoryEntry({ ...LEGACY, arena: match.arena.Name, participants: participants.slice(0, 5) }), LEGACY);
});

test('profile completion records a six-player or ten-player local match once and rejects an invalid result before changing counters', () => {
  const profile = new ProfileStore();
  const match = new Match(DATA, DATA.maps.find(map => map.GameModeVariation === 'GemGrab')!, 'shelly', 'Normal', 42, 'Ritmada');
  profile.complete(RESULT, 'shelly', { arena: match.arena.Name, fighters: match.fighters });
  assert.equal(profile.value.history[0].participants!.length, 6);
  assert.equal(profile.value.played, 1);
  assert.equal(profile.value.history[0].participants![0].trophies, 0);
  assert.equal(profile.value.trophies.shelly, 8);
  assert.throws(() => profile.complete({ ...RESULT, duration: NaN }, 'shelly'), /profile was not changed/);
  assert.equal(profile.value.played, 1);
  const solo = new Match(DATA, DATA.maps.find(map => map.GameModeVariation === 'Showdown')!, 'colt', 'Normal', 7, 'Ritmada');
  profile.complete({ ...RESULT, mode: 'Showdown' }, 'colt', { arena: solo.arena.Name, fighters: solo.fighters });
  assert.equal(profile.value.history[0].participants!.length, 10);
});

test('native time formatting retains the observed compact and duration units', () => {
  for (const [seconds, compact, expected] of [[0, true, '0s'], [60, true, '1m 0s'], [125, false, '2m 5s'], [3600, true, '1h'], [3661, true, '1h 1m'], [86461, true, '1d'], [3456000, true, '1M 10d']] as const) assert.equal(formatHistoryTime(seconds, compact, TEXTS), expected);
});

test('battle log metadata covers every source small portrait and complete-field result colors retain source markup', () => {
  const source = JSON.parse(readFileSync(new URL('../../../public/assets/native/battlelog/data.json', import.meta.url), 'utf8')) as BattlelogData;
  assert.equal(source.build.sha, DATA.build.sha);
  for (const brawler of DATA.roster) {
    const portrait = source.portraits[brawler.id];
    assert.equal(portrait.export, brawler.character.IconExportName + '_small');
    assert.ok(readFileSync(new URL('../public' + portrait.path, new URL("../../", import.meta.url))).length > 0);
  }
  const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/battlelog/ui.json', import.meta.url), 'utf8')) as NativeData;
  const field = graph.clips[graph.exports.battlelog_tvst_entry];
  const textId = field.children[field.names.indexOf('result_txt')];
  const native = new NativeUI({ ...graph, exports: { result: textId } });
  const svg = native.render(500, 200, [{ name: 'result', x: 0, y: 0 }], { text: new Map([['result', TEXTS.TID_BATTLE_LOG_TVST_RESULT_1]]) });
  assert.ok(svg.includes('fill="#cc0000"'));
  assert.ok(!svg.includes('&lt;c'));
  const rich = native.render(500, 200, [{ name: 'result', x: 0, y: 0 }], { text: new Map([['result', 'One <c00cc00>two words</c> three']]) });
  assert.ok(rich.includes('<tspan fill="#00cc00">two words</tspan>'));
});
