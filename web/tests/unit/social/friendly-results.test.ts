import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import type { GameData } from '../../../src/game/core/types';
import { readHistoryEntry } from '../../../src/platform/profile/history';
import { ProfileStore } from '../../../src/platform/profile/profile';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA = DATA.maps.find(map => map.GameModeVariation === 'GemGrab')!;

test('friendly results have no trophy change and do not touch profile state or storage', () => {
  const match = new Match(DATA, ARENA, 'shelly', 'Normal', 17, 'Friendly', false);
  (match as unknown as { finish(team: number, victory: boolean, rank: number): void }).finish(0, true, 1);
  assert.deepEqual(match.result && { ranked: match.result.ranked, trophyChange: match.result.trophyChange }, { ranked: false, trophyChange: 0 });

  const store = new ProfileStore();
  store.value.trophies.shelly = 125;
  const before = JSON.stringify(store.value);
  let saved = false;
  store.save = () => { saved = true; return true; };
  store.complete(match.result!, 'shelly', { arena: ARENA.Name, fighters: match.fighters });
  assert.equal(JSON.stringify(store.value), before);
  assert.equal(saved, false);
});

test('unmarked historical results are treated as ranked', () => {
  const old = { brawler: 'shelly', date: '2026-11-23T20:00:00Z', victory: true, trophyChange: 8, kills: 2, duration: 90, rank: 1, mode: 'GemGrab', team: 0 };
  assert.equal(readHistoryEntry(old)?.ranked, true);
});
