import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decodeNativeCollection, decodeNativeOpening, encodeNativeCollection, encodeNativeOpening, nativeBytes, nativeHex, NativeDeliveryReader, NativeDeliveryWriter, resolveNativeDelivery, type NativeDeliveryCollection, type NativeDeliverySource, type NativeOpeningResult } from '../../../src/platform/data/native-delivery';
import { acceptNativeDelivery, acknowledgeNativeOpening, acknowledgeNativeReward, acknowledgeReward, claimReward, nextPendingPresentation, readProgression, validateLedger } from '../../../src/platform/progression/progression';
import { ProfileStore } from '../../../src/platform/profile/profile';
import type { Row } from '../../../src/game/core/types';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const fixtures = read('../../research/native/reward-delivery/codec-fixtures.json') as {
  vints: { value: number; hex: string }[]; streams: { sequence: ['b' | 'v', number | boolean][]; hex: string }[];
  openings: { record: NativeOpeningResult; hex: string }[]; collections: { record: NativeDeliveryCollection; hex: string }[];
};
const milestones = read('../public/assets/native/trophy_world_common/data.json').milestones as Row[];
const source = (): NativeDeliverySource => ({ opening: fixtures.openings[0].hex, collections: [fixtures.collections[0].hex] });
const collectionSource = (record: NativeDeliveryCollection): NativeDeliverySource => ({ ...source(), collections: [nativeHex(encodeNativeCollection(record))] });

test('browser codec matches original ARM64 writers/readers on signed boundaries, packed booleans and record layouts', () => {
  assert.equal(fixtures.vints.length, 1053);
  for (const { value, hex } of fixtures.vints) {
    const writer = new NativeDeliveryWriter(); writer.vint(value); assert.equal(nativeHex(writer.finish()), hex, String(value));
    const reader = new NativeDeliveryReader(nativeBytes(hex)); assert.equal(reader.vint(), value); reader.finish();
  }
  for (const { sequence, hex } of fixtures.streams) {
    const writer = new NativeDeliveryWriter();
    for (const [kind, value] of sequence) if (kind === 'b') writer.boolean(value as boolean); else writer.vint(value as number);
    assert.equal(nativeHex(writer.finish()), hex);
    const reader = new NativeDeliveryReader(nativeBytes(hex));
    for (const [kind, value] of sequence) assert.equal(kind === 'b' ? reader.boolean() : reader.vint(), value);
    reader.finish();
  }
  for (const { record, hex } of fixtures.openings) {
    assert.equal(nativeHex(encodeNativeOpening(record)), hex); assert.deepEqual(decodeNativeOpening(nativeBytes(hex)), record);
  }
  for (const { record, hex } of fixtures.collections) {
    assert.equal(nativeHex(encodeNativeCollection(record)), hex); assert.deepEqual(decodeNativeCollection(nativeBytes(hex)), record);
  }
});

test('truncated records, invalid domains, excessive counts and unread tails fail the whole acquisition', () => {
  for (const [hex, decode] of [[fixtures.openings[5].hex, decodeNativeOpening], [fixtures.collections[0].hex, decodeNativeCollection]] as const) {
    const bytes = nativeBytes(hex);
    for (let length = 0; length < bytes.length; ++length) assert.throws(() => decode(bytes.slice(0, length)), `prefix ${length}`);
    assert.throws(() => decode(new Uint8Array([...bytes, 0])), /tail/);
  }
  for (const hex of ['80', '808080808000', '8080808010', 'c08080807f']) assert.throws(() => new NativeDeliveryReader(nativeBytes(hex)).vint());
  for (const hex of ['', 'A0', '0', 'xx']) assert.throws(() => nativeBytes(hex));
  const writer = new NativeDeliveryWriter(); writer.vint(-1);
  assert.throws(() => new NativeDeliveryReader(writer.finish()).list(() => 0), /count/);
  const large = new NativeDeliveryWriter(); large.vint(4097);
  assert.throws(() => new NativeDeliveryReader(large.finish()).list(() => 0), /count/);
  const wrong = { ...fixtures.openings[0].record, container: { classId: 79, index: 0 } };
  assert.throws(() => decodeNativeOpening(encodeNativeOpening(wrong)), /not a container/);
  for (const value of [NaN, 0x80000000, -0x80000001, 1.5]) assert.throws(() => new NativeDeliveryWriter().vint(value));
  assert.throws(() => new NativeDeliveryWriter().reference({ classId: 80, index: 1_000_000 }));
});

test('native delivery resolves only proven wallet branches and rejects an unsupported item without granting the earlier items', () => {
  assert.deepEqual(resolveNativeDelivery(source()).rewards, [
    { currency: 'Coins', amount: 200 }, { currency: 'Diamonds', amount: 9 }, { currency: 'PowerPoints', amount: 100 }, { currency: 'Bling', amount: 50 },
  ]);
  const before = readProgression(undefined)!, snapshot = JSON.stringify(before);
  for (const type of [10, 22, 23, 39, 999]) {
    const collection = structuredClone(fixtures.collections[0].record); collection.items[1].type = type;
    assert.throws(() => acceptNativeDelivery(before, milestones, 'unsupported', collectionSource(collection)), type === 22 ? /credit recruitment/ : /drop type/);
    assert.equal(JSON.stringify(before), snapshot);
  }
  const opening = structuredClone(fixtures.openings[0].record);
  for (const presentation of [2, 16, -1]) {
    opening.presentation = presentation;
    assert.throws(() => resolveNativeDelivery({ ...source(), opening: nativeHex(encodeNativeOpening(opening)) }), /presentation configuration/);
  }
  opening.presentation = 0; opening.container!.index = 5;
  assert.throws(() => resolveNativeDelivery({ ...source(), opening: nativeHex(encodeNativeOpening(opening)) }), /container presentation/);
  const collection = structuredClone(fixtures.collections[0].record); collection.items[1].amount = 0;
  assert.throws(() => acceptNativeDelivery(before, milestones, 'zero', collectionSource(collection)), /amount/);
  before.balances.Diamonds = 0x7fffffff;
  assert.throws(() => acceptNativeDelivery(before, milestones, 'overflow', source()), /overflow/);
  assert.equal(before.balances.Coins, 0, 'earlier item did not escape a failed reducer');
});

test('native receipt grants once, preserves arrival order across trophy claims and only advances presentation on acknowledgement', () => {
  let ledger = acceptNativeDelivery(undefined, milestones, 'before-road', source());
  const first = structuredClone(ledger);
  assert.deepEqual(ledger.balances, { Coins: 200, PowerPoints: 100, Credits: 0, Bling: 50, Diamonds: 9 });
  assert.deepEqual(acceptNativeDelivery(ledger, milestones, 'before-road', { collections: source().collections, opening: source().opening }), ledger);
  assert.throws(() => acceptNativeDelivery(ledger, milestones, 'before-road', { ...source(), opening: fixtures.openings[1].hex }), /different bytes/);
  ledger = claimReward(ledger, milestones, 1, 15);
  ledger = acceptNativeDelivery(ledger, milestones, 'after-road', source());
  ledger = claimReward(ledger, milestones, 2, 15);
  assert.equal(nextPendingPresentation(ledger)?.kind, 'native');
  assert.throws(() => acknowledgeReward(ledger, milestones, 1), /already changed/);
  assert.throws(() => acknowledgeNativeOpening(ledger, milestones, 'after-road'), /already changed/);
  const balances = structuredClone(ledger.balances);
  ledger = acknowledgeNativeOpening(ledger, milestones, 'before-road');
  assert.throws(() => acknowledgeNativeReward(ledger, milestones, 'before-road', 1), /already changed/);
  for (let index = 0; index < 4; index++) ledger = acknowledgeNativeReward(ledger, milestones, 'before-road', index);
  assert.equal(nextPendingPresentation(ledger)?.kind, 'trophy');
  assert.throws(() => acknowledgeNativeOpening(ledger, milestones, 'after-road'), /already changed/);
  ledger = acknowledgeReward(ledger, milestones, 1);
  assert.equal(nextPendingPresentation(ledger)?.kind, 'native');
  ledger = acknowledgeNativeOpening(ledger, milestones, 'after-road');
  for (let index = 0; index < 4; index++) ledger = acknowledgeNativeReward(ledger, milestones, 'after-road', index);
  ledger = acknowledgeReward(ledger, milestones, 2);
  assert.equal(nextPendingPresentation(ledger), null); assert.deepEqual(ledger.balances, balances);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger)), milestones), ledger);
  assert.equal(first.nativeDeliveries![0].stage, 'opening', 'caller input was not mutated');
  assert.deepEqual(acceptNativeDelivery(ledger, milestones, 'before-road', source()), ledger, 'completed receipt is still deduplicated');
  assert.throws(() => acknowledgeNativeOpening(ledger, milestones, 'before-road'));
  const corrupt = structuredClone(ledger); corrupt.nativeDeliveries![0].rewards[0].after++;
  assert.throws(() => validateLedger(corrupt, milestones), /totals/);
  const order = structuredClone(ledger); order.nativeDeliveries![0].stage = 'opening'; order.nativeDeliveries![0].rewardIndex = 0;
  assert.equal(readProgression(order), null);
});

test('profile commits native balances and raw receipt together; reload, quota failure, duplicate delivery and competing tabs cannot duplicate grants', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); let saved: string | null = null, fail = false, writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved, setItem: (_key: string, value: string) => { if (fail) throw new Error('quota'); saved = value; ++writes; } } });
  const opening = nativeBytes(source().opening), collections = source().collections.map(nativeBytes);
  try {
    const first = new ProfileStore(); first.save(); const snapshot = JSON.stringify(first.value);
    fail = true; await assert.rejects(first.receiveNativeDelivery(milestones, 'one', opening, collections), /Could not save/);
    assert.equal(JSON.stringify(first.value), snapshot); fail = false;
    const competitor = new ProfileStore();
    const outcomes = await Promise.allSettled([first.receiveNativeDelivery(milestones, 'one', opening, collections), competitor.receiveNativeDelivery(milestones, 'two', opening, collections)]);
    assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
    const reload = new ProfileStore(), receipt = reload.value.progression!.nativeDeliveries![0];
    assert.equal(reload.value.progression!.balances.Coins, 200); assert.equal(receipt.stage, 'opening');
    const writesBefore = writes; fail = true;
    await reload.receiveNativeDelivery(milestones, receipt.key, opening, collections);
    assert.equal(writes, writesBefore, 'duplicate requires no storage mutation');
    await assert.rejects(reload.acknowledgeNativeOpening(milestones, receipt.key), /Could not save/);
    assert.equal(reload.value.progression!.nativeDeliveries![0].stage, 'opening'); fail = false;
    await reload.acknowledgeNativeOpening(milestones, receipt.key);
    const again = new ProfileStore(); assert.equal(again.value.progression!.nativeDeliveries![0].stage, 'rewards');
    await again.acknowledgeNativeReward(milestones, receipt.key, 0);
    assert.equal(new ProfileStore().value.progression!.nativeDeliveries![0].rewardIndex, 1);
    assert.deepEqual(again.value.progression!.balances, reload.value.progression!.balances);
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});
