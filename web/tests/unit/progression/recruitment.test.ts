import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { creditFameValue, readLocalRecruitment } from '../../../src/platform/progression/recruitment';
import { acknowledgeReward, claimReward, readProgression, validateLedger } from '../../../src/platform/progression/progression';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { localRecruitRoadSnapshot } from '../../../src/ui/progression/recruit-road-data';
import type { Row, GameData } from '../../../src/game/core/types';
const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const milestones = read('../public/assets/native/trophy_world_common/data.json').milestones as Row[];
const game = read('../public/assets/game-data.json') as GameData;
const beforeCredits = () => claimReward(claimReward(undefined, milestones, 1, 15), milestones, 2, 15);

test('bounded Fame conversion matches eligible original allocator cases and the10054 fallback', () => {
  const audit = read('../../research/native/recruit-fulfillment/credit-audit.json'); assert.equal(audit.status, 'passed'); assert.equal(audit.cases.length, 870);
  let tested = 0;
  for (const c of audit.cases) if (c.avatarAvailable && c.incoming > 0 && c.required === null && c.futureCount === 0) {
    const expected = c.result.events.find((event: { kind: string }) => event.kind === 'fame')?.amount ?? 0;
    assert.equal(creditFameValue(c.oldPool + c.incoming, c.percentage ?? undefined), expected); tested++;
  }
  assert.equal(tested, 90);
  for (const bad of [-1, 0.5, NaN, Infinity, 0x7fffffff]) assert.throws(() => creditFameValue(bad));
});

test('ordinary TM_3 consumes its credit pool and records Fame with the original credit presentation,once', () => {
  const before = beforeCredits(), frozen = JSON.stringify(before), next = claimReward(before, milestones, 3, 15);
  assert.equal(JSON.stringify(before), frozen); assert.equal(next.balances.Credits, 0); assert.equal(next.localRecruitment?.fame, 160);
  assert.deepEqual(next.localRecruitment?.conversions, [{ index: 3, credits: 160, fame: 160, fameAfter: 160 }]);
  assert.deepEqual(next.pendingRewards?.at(-1), { index: 3, currency: 'Credits', amount: 160, after: 160 });
  assert.equal(localRecruitRoadSnapshot(game, next, milestones).fame, 160);
  let acknowledged = next;
  for (const index of [1, 2, 3]) acknowledged = acknowledgeReward(acknowledged, milestones, index);
  assert.equal(acknowledged.pendingRewards, undefined); assert.equal(acknowledged.localRecruitment?.fame, 160);
  assert.throws(() => claimReward(acknowledged, milestones, 3, 15), /previous reward/);
  assert.deepEqual(readProgression(JSON.parse(JSON.stringify(acknowledged))), acknowledged);
});

test('a legacy unspent pool is retained on read and consumed together with the next actual Credit grant', () => {
  const legacy = beforeCredits(); legacy.balances.Credits = 150;
  assert.equal(readProgression(legacy)?.localRecruitment, undefined); assert.equal(localRecruitRoadSnapshot(game, legacy, milestones).fame, 0);
  const next = claimReward(legacy, milestones, 3, 15);
  assert.equal(next.localRecruitment?.fame, 310); assert.equal(next.balances.Credits, 0); assert.equal(next.pendingRewards?.at(-1)?.after, 310);
  assert.equal(legacy.balances.Credits, 150); assert.doesNotThrow(() => validateLedger(next, milestones));
});

test('foreign,partial,duplicate and inconsistent conversion histories invalidate the full snapshot', () => {
  const valid = claimReward(beforeCredits(), milestones, 3, 15);
  for (const mutate of [(v: typeof valid) => { v.localRecruitment!.fame++; }, (v: typeof valid) => { v.localRecruitment!.build = 'foreign'; },
    (v: typeof valid) => { v.localRecruitment!.conversions.push(v.localRecruitment!.conversions[0]); },
    (v: typeof valid) => { v.localRecruitment!.conversions = Array(1); }]) {
    const copy = structuredClone(valid); mutate(copy); assert.equal(readProgression(copy), null);
  }
  const wrongSource = structuredClone(valid); wrongSource.localRecruitment!.conversions[0].index = 2;
  assert.throws(() => validateLedger(wrongSource, milestones), /provenance/);
  const changedPool = structuredClone(valid); changedPool.balances.Credits = 1;
  assert.throws(() => validateLedger(changedPool, milestones), /conversion totals/);
  assert.equal(readLocalRecruitment({}), null);
});

test('quota failure,mutable caller rows,reload and competing tabs cannot split or duplicate the grant/conversion', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); let saved: string | null = null, fail = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved, setItem: (_key: string, text: string) => { if (fail) throw new Error('quota'); saved = text; } } });
  try {
    new ProfileStore().save(); const first = new ProfileStore(); first.value.statistics.highestTrophies = 15; first.save();
    await first.claimTrophyReward(milestones, 1); await first.claimTrophyReward(milestones, 2);
    const before = saved, memory = JSON.stringify(first.value); fail = true;
    await assert.rejects(first.claimTrophyReward(milestones, 3), /Could not save/); fail = false;
    assert.equal(saved, before); assert.equal(JSON.stringify(first.value), memory);
    const competitor = new ProfileStore(), mutable = structuredClone(milestones), committing = first.claimTrophyReward(mutable, 3);
    mutable[3].RewardCount = '999'; const competing = competitor.claimTrophyReward(milestones, 3);
    const result = await Promise.allSettled([committing, competing]); assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
    const reload = new ProfileStore(); assert.equal(reload.value.progression?.localRecruitment?.fame, 160);
    assert.equal(reload.value.progression?.balances.Credits, 0); assert.equal(reload.value.progression?.localRecruitment?.conversions.length, 1);
    for (const index of [1, 2, 3]) await reload.acknowledgeTrophyReward(milestones, index);
    assert.equal(new ProfileStore().value.progression?.localRecruitment?.fame, 160);
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});
