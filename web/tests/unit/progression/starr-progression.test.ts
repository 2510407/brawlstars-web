import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import catalog from '../../../src/data/starr-catalog.json';
import { resolveTrophyStarrDelivery } from '../../../src/platform/progression/starr-catalog';
import { acceptNativeDelivery, claimTrophyStarrDelivery, claimReward, acknowledgeReward, acknowledgeNativeOpening, acknowledgeNativeReward, nextPendingPresentation, validateLedger, type Progression } from '../../../src/platform/progression/progression';
import { encodeNativeCollection, encodeNativeOpening, nativeBytes, nativeHex, type NativeDeliverySource, type NativeDropItem } from '../../../src/platform/data/native-delivery';
import { ProfileStore } from '../../../src/platform/profile/profile';
import type { Row } from '../../../src/game/core/types';

const CONFIG = { milestone: 11, peak: 85, container: 0, amount: 50, type: 7 } as const;
const milestones = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json', import.meta.url), 'utf8')).milestones as Row[];
function beforeDrop() {
  let value: Progression | undefined;
  for (let index = 1; index < CONFIG.milestone; ++index) value = claimReward(value, milestones, index, CONFIG.peak);
  return value!;
}
function source(container: number = CONFIG.container, amount: number = CONFIG.amount, type: number = CONFIG.type): NativeDeliverySource {
  const item: NativeDropItem = { amount, type, data: [null, null, null, null], fields: [0, 0, 0, 0, 0, 0], flag: false };
  return { opening: nativeHex(encodeNativeOpening({ container: { classId: 80, index: container }, entries: [], presentation: 0, tapCount: -1, counters: [] })),
    collections: [nativeHex(encodeNativeCollection({ identifier: 0, items: [item] }))] };
}

test('all direct wallet rows are accepted only for their source container and amount; no fallback or random draw is inferred', () => {
  const types: Record<string, number> = { Coins: 7, PowerPoints: 24, Bling: 25 };
  let tested = 0;
  for (const [index, container] of catalog.containers.entries()) for (const row of container.rewards) if (types[row.TypeName]) {
    const amount = Number(row.AmountMin), result = resolveTrophyStarrDelivery(source(index, amount, types[row.TypeName]));
    assert.deepEqual(result.sourceRewardNames, [row.Name]);
    assert.throws(() => resolveTrophyStarrDelivery(source(index, amount - 1, types[row.TypeName])));
    ++tested;
  }
  assert.equal(tested, 10);
  for (const [container, amount, type] of [[4, 1000, 7], [0, 100, 7], [0, 9, 8], [0, 10, 22], [5, 50, 7]]) assert.throws(() => resolveTrophyStarrDelivery(source(container, amount, type)));
  const multiple = source(); multiple.collections.push(multiple.collections[0]);
  assert.throws(() => resolveTrophyStarrDelivery(multiple), /one resolved reward/);
});

test('TM_11 and the supplied result are one ordered grant, followed by TM_12; reload does not redraw or credit twice', () => {
  const before = beforeDrop(), snapshot = structuredClone(before), input = source();
  let ledger = claimTrophyStarrDelivery(before, milestones, 11, CONFIG.peak, input);
  assert.deepEqual(before, snapshot);
  assert.equal(ledger.balances.Coins, before.balances.Coins + 50); assert.equal(ledger.claimed.at(-1), 11);
  assert.equal(ledger.nativeDeliveries![0].trophyIndex, 11); assert.equal(ledger.nativeDeliveries![0].afterTrophyIndex, 11);
  assert.deepEqual(claimTrophyStarrDelivery(JSON.parse(JSON.stringify(ledger)), milestones, 11, CONFIG.peak, input), ledger);
  assert.throws(() => claimTrophyStarrDelivery(ledger, milestones, 11, CONFIG.peak, source(1, 100)), /different bytes/);
  assert.throws(() => claimReward(ledger, milestones, 11, CONFIG.peak));
  ledger = claimReward(ledger, milestones, 12, CONFIG.peak);
  for (const index of [1, 2, 3, 5, 7, 8, 9, 10]) ledger = acknowledgeReward(ledger, milestones, index);
  const balance = structuredClone(ledger.balances);
  assert.equal(nextPendingPresentation(ledger)?.kind, 'native');
  assert.throws(() => acknowledgeReward(ledger, milestones, 12), /already changed/);
  ledger = acknowledgeNativeOpening(ledger, milestones, 'trophy-starr:11');
  ledger = acknowledgeNativeReward(ledger, milestones, 'trophy-starr:11', 0);
  assert.equal(nextPendingPresentation(ledger)?.kind, 'trophy');
  ledger = acknowledgeReward(ledger, milestones, 12);
  assert.deepEqual(ledger.balances, balance); assert.equal(nextPendingPresentation(ledger), null);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger)), milestones), ledger);
  assert.deepEqual(claimTrophyStarrDelivery(ledger, milestones, 11, CONFIG.peak, input), ledger);
});

test('unreached, out-of-order, unsupported and malformed trophy deliveries leave the whole caller ledger unchanged', () => {
  const before = beforeDrop(), snapshot = JSON.stringify(before);
  const cases: [number, number | null, NativeDeliverySource][] = [[11, 79, source()], [11, null, source()], [12, 100, source()], [11, 80, source(4, 1000)], [11, 80, { ...source(), collections: ['00'] }]];
  for (const [index, peak, input] of cases) {
    assert.throws(() => claimTrophyStarrDelivery(before, milestones, index, peak, input)); assert.equal(JSON.stringify(before), snapshot);
  }
  const changed = structuredClone(milestones); changed[11].RewardCount = '2';
  assert.throws(() => claimTrophyStarrDelivery(before, changed, 11, 80, source()), /one normal/);
  const reserved = acceptNativeDelivery(before, milestones, 'overflow-fixture', source(0, 0x7fffffff - before.balances.Coins));
  assert.throws(() => claimTrophyStarrDelivery(reserved, milestones, 11, 80, source()), /overflow/);
});

test('saved trophy provenance, byte contents, number of rewards and exact balance endpoints are revalidated', () => {
  const ledger = claimTrophyStarrDelivery(beforeDrop(), milestones, 11, 80, source());
  for (const mutate of [
    (v: Progression) => { delete v.nativeDeliveries; },
    (v: Progression) => { delete v.nativeDeliveries![0].trophyIndex; },
    (v: Progression) => { v.nativeDeliveries![0].trophyIndex = 10; },
    (v: Progression) => { v.nativeDeliveries![0].key = 'different'; },
    (v: Progression) => { v.nativeDeliveries![0].afterTrophyIndex = 10; },
    (v: Progression) => { v.nativeDeliveries![0].source = source(0, 9, 8); },
    (v: Progression) => { v.nativeDeliveries![0].rewards[0].after++; },
  ]) { const copy = structuredClone(ledger); mutate(copy); assert.throws(() => validateLedger(copy, milestones)); }
});

test('ProfileStore atomically saves a milestone delivery, rolls back quota failures, snapshots input and rejects competing tabs', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); let saved: string | null = null, fail = false, writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved, setItem: (_key: string, value: string) => { if (fail) throw new Error('quota'); saved = value; writes++; } } });
  const bytes = () => ({ opening: nativeBytes(source().opening), collections: source().collections.map(nativeBytes) });
  try {
    const first = new ProfileStore(); first.value.statistics.highestTrophies = CONFIG.peak; first.value.trophies.shelly = CONFIG.peak; first.value.progression = beforeDrop(); first.save();
    const original = JSON.stringify(first.value); fail = true; let input = bytes();
    await assert.rejects(first.receiveTrophyStarrDelivery(milestones, 11, input.opening, input.collections), /Could not save/);
    assert.equal(JSON.stringify(first.value), original); fail = false;
    const other = new ProfileStore(); input = bytes();
    const pending = first.receiveTrophyStarrDelivery(milestones, 11, input.opening, input.collections); input.opening.fill(0); input.collections[0].fill(0);
    const race = await Promise.allSettled([pending, other.receiveTrophyStarrDelivery(milestones, 11, bytes().opening, bytes().collections)]);
    assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
    const reload = new ProfileStore(); assert.equal(reload.value.progression!.claimed.at(-1), 11);
    assert.equal(reload.value.progression!.balances.Coins, beforeDrop().balances.Coins + 50);
    const count = writes; input = bytes(); fail = true;
    await reload.receiveTrophyStarrDelivery(milestones, 11, input.opening, input.collections); assert.equal(writes, count);
    fail = false; await reload.claimTrophyReward(milestones, 12);
    assert.equal(new ProfileStore().value.progression!.claimed.at(-1), 12);
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});
