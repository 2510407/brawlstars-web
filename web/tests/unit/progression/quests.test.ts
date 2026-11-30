import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { claimReward, dailyQuestsUnlocked, readProgression } from '../../../src/platform/progression/progression';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { QUEST_BUILD, validateQuests, type QuestsData } from '../../../src/ui/progression/native-quests';
import { localQuests, LOCAL_QUESTS_KEY, readLocalQuestSession, type LocalQuestStorage } from '../../../src/platform/progression/local-quests';
import type { Row } from '../../../src/game/core/types';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const data = read('../public/assets/native/quests/data.json') as QuestsData;
const native = new NativeUI(read('../public/assets/native/quests/ui.json') as NativeData);
const milestones = read('../public/assets/native/trophy_world_common/data.json').milestones as Row[];

test('quest scene identity, feature bindings and session shape reject drift before publication', () => {
  validateQuests(data, native, QUEST_BUILD.sha);
  assert.deepEqual(data.unlocks.daily, milestones[6]); assert.deepEqual(data.unlocks.season, milestones[33]);
  for (const change of [(d: QuestsData) => { d.build.sha = 'other'; }, (d: QuestsData) => { d.unlocks.daily.TrophyCount = '20'; }, (d: QuestsData) => { d.unlocks.season.RewardType = 'DailyQuestsFeature'; }, (d: QuestsData) => { delete (d.sessionInputs as Partial<QuestsData['sessionInputs']>).seasonNumbers; }]) {
    const copy = structuredClone(data); change(copy); assert.throws(() => validateQuests(copy, native, QUEST_BUILD.sha));
  }
  const graph = structuredClone(native.data); delete graph.exports.quests_popup;
  assert.throws(() => validateQuests(data, new NativeUI(graph), QUEST_BUILD.sha), /incomplete/);
});

test('daily access requires the ordered 40-trophy receipt; claiming it leaves balances unchanged', () => {
  let ledger = readProgression(undefined)!;
  assert.equal(dailyQuestsUnlocked(ledger), false); assert.equal(dailyQuestsUnlocked(null), false);
  for (const index of [1, 2, 3, 4, 5]) ledger = claimReward(ledger, milestones, index, 40);
  const before = structuredClone(ledger);
  for (const peak of [null, 0, 39]) assert.throws(() => claimReward(ledger, milestones, 6, peak), /not been reached/);
  assert.equal(dailyQuestsUnlocked(ledger), false);
  const next = claimReward(ledger, milestones, 6, 40);
  assert.equal(dailyQuestsUnlocked(next), true); assert.deepEqual(next.balances, before.balances); assert.deepEqual(ledger, before);
  assert.throws(() => claimReward(next, milestones, 6, 40), /previous reward/);
  for (const field of ['RewardType', 'RewardExtraData', 'RewardCount'] as const) {
    const altered = structuredClone(milestones); altered[6][field] = field === 'RewardType' ? 'QuestsFeature' : '1';
    assert.throws(() => claimReward(ledger, altered, 6, 40));
  }
  let continued = next;
  for (const index of [7, 8, 9, 10]) continued = claimReward(continued, milestones, index, 75);
  assert.deepEqual(continued.balances, { Coins: 600, PowerPoints: 500, Credits: 0, Bling: 0, Diamonds: 0 }); assert.equal(continued.localRecruitment?.fame, 160);
  assert.throws(() => claimReward(continued, milestones, 11, 80), /draw is unavailable/);
});

test('fictional local objectives persist their periods and project only recorded history', () => {
  class Storage implements LocalQuestStorage { values = new Map<string, string>(); getItem(key: string) { return this.values.get(key) ?? null; } setItem(key: string, value: string) { this.values.set(key, value); } }
  const storage = new Storage(), now = new Date('2026-11-29T15:00:00Z');
  const first = localQuests([], storage, now), saved = storage.getItem(LOCAL_QUESTS_KEY);
  assert.equal(first.daily.length, 3); assert.equal(first.season.length, 3);
  assert.ok(first.daily.every(quest => quest.progress === 0));
  assert.equal(readLocalQuestSession(JSON.parse(saved!))?.createdAt, now.getTime());
  const history = [
    { brawler: 'shelly', date: '2026-11-29T10:00:00Z', victory: true, trophyChange: 8, kills: 2, duration: 90, rank: 1, team: 0, mode: 'GemGrab', ranked: true },
    { brawler: 'shelly', date: '2026-11-29T11:00:00Z', victory: false, trophyChange: -2, kills: 1, duration: 80, rank: 2, team: 0, mode: 'Showdown', ranked: true },
    { brawler: 'shelly', date: '2026-11-28T23:00:00Z', victory: true, trophyChange: 8, kills: 9, duration: 100, rank: 1, team: 0, mode: 'Bounty', ranked: true },
  ] as const;
  const projected = localQuests(history, storage, now);
  assert.deepEqual(projected.daily.map(quest => quest.progress), [2, 1, 3]);
  assert.deepEqual(projected.season.map(quest => quest.progress), [3, 2, 12]);
  assert.equal(storage.getItem(LOCAL_QUESTS_KEY), saved, 'reopening during a period keeps the persisted session');
  const nextDay = localQuests(history, storage, new Date('2026-11-30T00:00:00Z'));
  assert.equal(nextDay.session.dailyDate, '2026-11-30'); assert.ok(nextDay.daily.every(quest => quest.progress === 0));
  assert.equal(nextDay.session.seasonMonth, '2026-11'); assert.ok(nextDay.season.every(quest => quest.progress === 3 || quest.progress === 2 || quest.progress === 12));
  const nextMonth = localQuests(history, storage, new Date('2026-12-01T00:00:00Z'));
  assert.equal(nextMonth.session.seasonMonth, '2026-12'); assert.ok(nextMonth.season.every(quest => quest.progress === 0));
  assert.equal(readLocalQuestSession({ ...first.session, dailyDate: 'not-a-date' }), null);
});
