import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { acceptNativeDelivery, acknowledgeNativeOpening, acknowledgeNativeReward, acknowledgeReward, claimReward, claimTrophyStarrDelivery, nextPendingPresentation, readProgression, validateLedger, type Progression } from '../../../src/platform/progression/progression';
import { encodeNativeCollection, encodeNativeOpening, nativeHex, resolveNativeDelivery, type NativeDeliverySource } from '../../../src/platform/data/native-delivery';
import { nativeRewardFrame, validateDoublerPresentation } from '../../../src/ui/progression/native-rewards';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import type { Row } from '../../../src/game/core/types';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const CONFIG = { build: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', amount: 100, collection: 100 } as const;
const milestones = read('../public/assets/native/trophy_world_common/data.json').milestones as Row[];
function source(amount: number = CONFIG.amount, container = 0, identifier: number = CONFIG.collection): NativeDeliverySource {
  return { opening: nativeHex(encodeNativeOpening({ container: { classId: 80, index: container }, entries: [], presentation: 0, tapCount: -1, counters: [] })),
    collections: [nativeHex(encodeNativeCollection({ identifier, items: [{ amount, type: 2, data: [null, null, null, null], fields: [0, 0, 0, 0, 0, 0], flag: false }] }))] };
}
function beforeDrop() {
  let value: Progression | undefined;
  for (let i = 1; i <= 10; ++i) value = claimReward(value, milestones, i, 85);
  for (const i of [1, 2, 3, 5, 7, 8, 9, 10]) value = acknowledgeReward(value, milestones, i);
  return value!;
}

test('original drop2 uses a separate XP-doubler counter, never wallet coins, and persists exactly once through TM_11', () => {
  const before = beforeDrop(), original = structuredClone(before);
  let ledger = claimTrophyStarrDelivery(before, milestones, 11, 80, source());
  assert.deepEqual(before, original); assert.deepEqual(ledger.balances, before.balances); assert.equal(ledger.tokenDoublers, 100);
  assert.deepEqual(resolveNativeDelivery(source()).rewards, [{ currency: 'TokenDoubler', amount: 100, bonus: false }]);
  assert.equal(resolveNativeDelivery(source(100, 0, 0)).rewards[0].bonus, true);
  assert.equal(nextPendingPresentation(ledger)?.kind, 'native');
  assert.deepEqual(claimTrophyStarrDelivery(JSON.parse(JSON.stringify(ledger)), milestones, 11, 80, source()), ledger);
  ledger = acknowledgeNativeOpening(ledger, milestones, 'trophy-starr:11');
  ledger = acknowledgeNativeReward(ledger, milestones, 'trophy-starr:11', 0);
  ledger = claimReward(ledger, milestones, 12, 85);
  assert.equal(ledger.tokenDoublers, 100); assert.equal(ledger.balances.Coins, before.balances.Coins + 1000);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger)), milestones), ledger);
});

test('all three source doubler amounts are valid only in their source normal container; malformed histories fail atomically', () => {
  for (const [container, amount] of [[0, 100], [1, 200], [2, 500]]) {
    const before = beforeDrop(), snapshot = JSON.stringify(before);
    assert.equal(claimTrophyStarrDelivery(before, milestones, 11, 80, source(amount, container)).tokenDoublers, amount);
    assert.throws(() => claimTrophyStarrDelivery(before, milestones, 11, 80, source(amount + 1, container)));
    assert.equal(JSON.stringify(before), snapshot);
  }
  const ledger = claimTrophyStarrDelivery(beforeDrop(), milestones, 11, 80, source());
  for (const mutate of [(v: Progression) => { delete v.tokenDoublers; }, (v: Progression) => { v.tokenDoublers = 101; },
    (v: Progression) => { v.nativeDeliveries![0].rewards[0].bonus = true; }, (v: Progression) => { delete v.nativeDeliveries; }]) {
    const copy = structuredClone(ledger); mutate(copy); assert.throws(() => validateLedger(copy, milestones));
  }
  for (const n of [null, -1, NaN, 1.5, 0x80000000]) assert.equal(readProgression({ ...readProgression(undefined), tokenDoublers: n }), null);
});

test('mixed legacy grants and multiple doubler receipts preserve reverse totals and reject overflow without partial writes', () => {
  const legacy = readProgression(undefined)!; assert.equal('tokenDoublers' in legacy, false);
  let ledger = acceptNativeDelivery(legacy, milestones, 'one', source(200));
  ledger = acceptNativeDelivery(ledger, milestones, 'two', source(500));
  assert.equal(ledger.tokenDoublers, 700); assert.deepEqual(ledger.balances, legacy.balances);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger)), milestones), ledger);
  ledger = acceptNativeDelivery(ledger, milestones, 'limit', source(0x7fffffff - 700));
  const snapshot = JSON.stringify(ledger);
  assert.throws(() => acceptNativeDelivery(ledger, milestones, 'overflow', source(1)), /overflow/); assert.equal(JSON.stringify(ledger), snapshot);
});

test('stored browser increments match all nonoverflow original ARM64 cases and reject each wrapped native case', () => {
  const fixtures = read('../../research/native/starr-selection/doubler-fixtures.json') as { before: number; amount: number; afterUnsigned32: number; browserOverflow: boolean }[];
  assert.equal(fixtures.length, 25);
  for (const fixture of fixtures) {
    const before = fixture.before ? acceptNativeDelivery(undefined, milestones, 'initial', source(fixture.before)) : readProgression(undefined)!;
    const snapshot = JSON.stringify(before);
    if (fixture.browserOverflow) assert.throws(() => acceptNativeDelivery(before, milestones, 'increment', source(fixture.amount)), /overflow/);
    else assert.equal(acceptNativeDelivery(before, milestones, 'increment', source(fixture.amount)).tokenDoublers, fixture.afterUnsigned32);
    assert.equal(JSON.stringify(before), snapshot);
  }
});

test('original doubler graph renders its source title, quantity, description and collection bonus without a fabricated sound', () => {
  const graph = read('../public/assets/native/reward_doubler/ui.json') as NativeData, native = new NativeUI(graph);
  validateDoublerPresentation(native, CONFIG.build);
  const foreign = structuredClone(graph); foreign.source.sourceSha256 = 'wrong'; assert.throws(() => validateDoublerPresentation(new NativeUI(foreign), CONFIG.build));
  const texts = read('../public/assets/native/texts.json');
  const assets = { rewards: { native, doubler: native, data: read('../public/assets/native/rewards/data.json') }, texts, state: NativeAssets.prototype.state } as NativeAssets;
  const width = Object.getOwnPropertyDescriptor(globalThis, 'innerWidth'), height = Object.getOwnPropertyDescriptor(globalThis, 'innerHeight');
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1440 }); Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 900 });
  try {
    for (const amount of [100, 200, 500]) for (const bonus of [false, true]) {
      const svg = nativeRewardFrame(assets, { index: 11, currency: 'TokenDoubler', amount, after: amount, bonus }, 30);
      assert.ok(svg.includes('XP DOUBLERS')); assert.ok(svg.includes(`+ ${amount}`)); assert.ok(!/NaN|Infinity/.test(svg));
      assert.equal(svg.includes(texts.TID_GATCHA_SCREEN_TICKET_DROP_BONUS), bonus);
    }
    assert.ok(Object.values(graph.clips).every(c => Object.keys(c.labels).length === 0));
  } finally {
    if (width) Object.defineProperty(globalThis, 'innerWidth', width); else Reflect.deleteProperty(globalThis, 'innerWidth');
    if (height) Object.defineProperty(globalThis, 'innerHeight', height); else Reflect.deleteProperty(globalThis, 'innerHeight');
  }
});
