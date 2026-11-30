import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { acknowledgeReward, claimReward, readProgression, validateLedger } from '../../../src/platform/progression/progression';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { REWARD_BUILD, rewardTimeline, rewardVariant, validateRewardPresentation, type RewardPresentationData } from '../../../src/ui/progression/native-rewards';
import type { Row } from '../../../src/game/core/types';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const milestones = read('../public/assets/native/trophy_world_common/data.json').milestones as Row[];
const data = read('../public/assets/native/rewards/data.json') as RewardPresentationData;
const native = new NativeUI(read('../public/assets/native/rewards/ui.json') as NativeData);

test('currency receipts queue with the grant, acknowledge in order and cannot credit again', () => {
  let ledger = readProgression(undefined)!;
  for (const i of [1, 2, 3]) ledger = claimReward(ledger, milestones, i, 15);
  assert.deepEqual(ledger.pendingRewards, [{ index: 1, currency: 'PowerPoints', amount: 200, after: 200 }, { index: 2, currency: 'Coins', amount: 200, after: 200 }, { index: 3, currency: 'Credits', amount: 160, after: 160 }]);
  const before = structuredClone(ledger);
  assert.throws(() => acknowledgeReward(ledger, milestones, 2), /already changed/);
  ledger = acknowledgeReward(ledger, milestones, 1);
  assert.deepEqual(ledger.balances, before.balances); assert.deepEqual(ledger.claimed, before.claimed); assert.equal(before.pendingRewards?.length, 3);
  assert.throws(() => acknowledgeReward(ledger, milestones, 1));
  for (const i of [2, 3]) ledger = acknowledgeReward(ledger, milestones, i);
  assert.equal(ledger.pendingRewards, undefined);
  for (const pending of [null, [{ index: 1, currency: 'Coins', amount: 200, after: 200 }], [{ index: 1, currency: 'PowerPoints', amount: 199, after: 200 }], [{ index: 1, currency: 'PowerPoints', amount: 200, after: 201 }], [...before.pendingRewards!, before.pendingRewards![0]]]) {
    const copy = { ...before, pendingRewards: pending };
    const parsed = readProgression(copy);
    if (parsed) assert.throws(() => validateLedger(parsed, milestones));
  }
  assert.equal(readProgression({ ...before, pendingRewards: undefined })?.pendingRewards, undefined, 'legacy grants do not fabricate pending presentations');
  const inconsistent = { ...before, claimed: [1, 2, 3, 4, 5], balances: { ...before.balances, PowerPoints: 300 }, pendingRewards: [...before.pendingRewards!, { index: 5, currency: 'PowerPoints' as const, amount: 100, after: 250 }] };
  assert.throws(() => validateLedger(inconsistent, milestones), /totals are inconsistent/);
  const invalidThreshold = structuredClone(milestones); invalidThreshold[1].TrophyCount = 'not-a-number';
  assert.throws(() => claimReward(readProgression(undefined), invalidThreshold, 1, 100));
});

test('pending reward and acknowledgement survive reload, quota failure and competing tabs atomically', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); let saved: string | null = null, fail = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved, setItem: (_key: string, value: string) => { if (fail) throw new Error('quota'); saved = value; } } });
  try {
    const first = new ProfileStore(); first.value.statistics.highestTrophies = 1; first.save(); await first.claimTrophyReward(milestones, 1);
    const reload = new ProfileStore(), competitor = new ProfileStore(), snapshot = JSON.stringify(reload.value);
    assert.equal(reload.value.progression?.pendingRewards?.[0].amount, 200);
    fail = true; await assert.rejects(reload.acknowledgeTrophyReward(milestones, 1), /Could not save/); assert.equal(JSON.stringify(reload.value), snapshot); fail = false;
    const results = await Promise.allSettled([reload.acknowledgeTrophyReward(milestones, 1), competitor.acknowledgeTrophyReward(milestones, 1)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    const final = new ProfileStore(); assert.equal(final.value.progression?.pendingRewards, undefined); assert.equal(final.value.progression?.balances.PowerPoints, 200);
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});

test('source amount boundaries select actual icon variants and reject resource drift', () => {
  validateRewardPresentation(data, native, REWARD_BUILD.sha);
  assert.deepEqual([24, 25, 49, 50, 99, 100, 299, 300].map(n => rewardVariant('Coins', n, data)), [0, 1, 1, 2, 2, 3, 3, 4]);
  assert.deepEqual([3, 4, 5, 6, 8, 9].map(n => rewardVariant('Diamonds', n, data)), [0, 1, 1, 2, 2, 3]);
  assert.deepEqual([50, 51, 2000, 2001].map(n => rewardVariant('Credits', n, data)), [0, 1, 1, 2]);
  const copy = structuredClone(data); copy.creditsFrames[0].max = 49; assert.throws(() => validateRewardPresentation(copy, native, REWARD_BUILD.sha));
  for (const root of Object.values(REWARD_BUILD.roots)) {
    const frames = rewardTimeline(native, root, 20, new Map([[`${root}/${root.includes('generic_power') ? 'rarity_bg' : 'icon_animation'}`, 0]]));
    for (const [path, frame] of frames) assert.ok(Number.isSafeInteger(frame) && frame >= 0, path);
  }
});

test('reward child clocks retain their entry time across skipped samples and restart after a disappearance', () => {
  const base = { names: [], children: [], blending: [], labels: {}, fps: 10, scalingGrid: null };
  const graph: NativeData = { ...native.data, exports: { root: 1 }, clips: {
    1: { ...base, names: ['child'], children: [2], frames: [[], [], [[0, 0, 0]], [[0, 0, 0]], [], [[0, 0, 0]]] },
    2: { ...base, frames: [[], [], [], [], []] },
  } };
  const fixture = new NativeUI(graph);
  assert.equal(rewardTimeline(fixture, 'root', 0.35, new Map()).get('root/child'), 1);
  assert.equal(rewardTimeline(fixture, 'root', 0.55, new Map()).get('root/child'), 0);
  assert.equal(rewardTimeline(fixture, 'root', 1.5, new Map()).get('root/child'), 4);
});
