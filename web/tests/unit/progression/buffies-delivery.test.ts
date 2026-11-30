import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BUFFIES_DELIVERY_BUILD, decodeBuffiesNotification, encodeBuffiesNotification, prepareBuffiesNotification, preparedBuffiesResults, readBuffiesInbox, resolveBuffiesNotification, validateBuffiesDeliveryCatalogue, type BuffiesDeliveryCatalogue, type BuffiesNotification } from '../../../src/platform/progression/buffies-delivery';
import { NativeDeliveryWriter, nativeBytes, nativeHex } from '../../../src/platform/data/native-delivery';
import { ProfileStore } from '../../../src/platform/profile/profile';

const load = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const catalogue = load('../public/assets/native/buffies/delivery.json') as BuffiesDeliveryCatalogue;
const fixtures = load('../../research/native/buffies-delivery/codec-fixtures.json') as {
  notifications: { record: BuffiesNotification; hex: string }[];
  selections: { record: BuffiesNotification; selected: { cardIndex: number | null; skinIndex: number | null; machineIndex: number | null; metaType: number | null } }[];
};
const source = (index = 0) => fixtures.notifications[index].hex;
const notification = (id: number, index = 0) => ({ ...structuredClone(fixtures.notifications[index].record), identifier: id });

test('notification100 byte codec matches489 complete original ARM64 writer/reader round trips', () => {
  assert.equal(fixtures.notifications.length, 489);
  for (const { record, hex } of fixtures.notifications) {
    assert.equal(nativeHex(encodeBuffiesNotification(record)), hex);
    assert.deepEqual(decodeBuffiesNotification(nativeBytes(hex)), record);
  }
});

test('all99 cards,132 skins and first-result order match234 original ARM64 selections', () => {
  validateBuffiesDeliveryCatalogue(catalogue); assert.equal(fixtures.selections.length, 234);
  for (const { record, selected } of fixtures.selections) {
    const bytes = encodeBuffiesNotification(record);
    if (selected.machineIndex === null) { assert.throws(() => resolveBuffiesNotification(bytes, catalogue)); continue; }
    const result = resolveBuffiesNotification(bytes, catalogue);
    assert.equal(result.card?.index ?? null, selected.cardIndex);
    assert.equal(result.skin.index, selected.skinIndex);
    assert.equal(catalogue.machines.find(m => m.name === result.machine)?.index, selected.machineIndex);
    assert.equal(result.card?.metaType ?? null, selected.metaType);
    assert.equal(result.dataId, (result.card ? 23 : 29) * 1000000 + (selected.cardIndex ?? selected.skinIndex!));
  }
  const a = notification(1); a.rewards[0]!.data = { classId: 23, index: catalogue.cards[98].index };
  assert.equal(resolveBuffiesNotification(encodeBuffiesNotification(a), catalogue).card!.index, catalogue.cards[0].index, 'card slot comes from field16, not the data reference');
});

test('incomplete, unsupported, excessive and malformed notifications fail as one snapshot', () => {
  const cases = [fixtures.notifications[0], fixtures.notifications[232], fixtures.notifications.at(-1)!];
  for (const fixture of cases) {
    const bytes = nativeBytes(fixture.hex);
    for (let size = 0; size < bytes.length; size++) assert.throws(() => decodeBuffiesNotification(bytes.slice(0, size)));
    assert.throws(() => decodeBuffiesNotification(new Uint8Array([...bytes, 0])), /tail/);
  }
  for (const item of [{ ...notification(1).rewards[0]!, field0: 7 }, { ...notification(1).rewards[0]!, field16: -1 }, { field0: 4, field4: 1, data: null, field16: 0 }]) {
    const record = notification(1); record.rewards.push(item);
    assert.throws(() => prepareBuffiesNotification(undefined, nativeHex(encodeBuffiesNotification(record)), catalogue));
  }
  const many = notification(1); many.rewards = Array(17).fill(null); assert.throws(() => encodeBuffiesNotification(many), /slots/);
  const writer = new NativeDeliveryWriter(); writer.integer(1); writer.boolean(false); writer.integer(0); writer.integer(900001);
  assert.throws(() => decodeBuffiesNotification(writer.finish()), /string byte length/);
  for (const message of ['a\0b', '\ud800']) assert.throws(() => encodeBuffiesNotification({ ...notification(1), message }), /UTF-8/);
  const invalid = new NativeDeliveryWriter(); invalid.integer(1); invalid.boolean(false); invalid.integer(0); invalid.integer(1);
  assert.throws(() => decodeBuffiesNotification(new Uint8Array([...invalid.finish(), 255])), /encoded data|encoding/i);
});

test('wrong build, stale table domains and broken card/skin bindings reject before acquisition', () => {
  const mutations: ((d: BuffiesDeliveryCatalogue) => void)[] = [d => { d.build.version = '70.648'; }, d => { d.tableCounts.cards++; },
    d => { d.cards[0].skinIndex = -1; }, d => { d.cards[0].kind = 'skin' as never; }, d => { d.skins[0].conf.Character = ''; },
    d => { d.cards[1].index = d.cards[0].index; }, d => { d.cards[0].machine = 'missing'; }, d => { d.skins.pop(); }];
  for (const mutate of mutations) { const copy = structuredClone(catalogue); mutate(copy); assert.throws(() => prepareBuffiesNotification(undefined, source(), copy)); }
});

test('durable inbox is idempotent, detects changed IDs and rejects a corrupt retained result without replacing it', () => {
  const first = prepareBuffiesNotification(undefined, source(), catalogue), saved = JSON.stringify(first);
  assert.deepEqual(prepareBuffiesNotification(first, source(), catalogue), first);
  const changed = notification(0, 1); assert.throws(() => prepareBuffiesNotification(first, nativeHex(encodeBuffiesNotification(changed)), catalogue), /different bytes/);
  assert.equal(JSON.stringify(first), saved); assert.equal(preparedBuffiesResults(first, catalogue)[0].card?.name, catalogue.cards[0].name);
  const corrupt = structuredClone(first); corrupt.notifications.push('ff'); assert.equal(readBuffiesInbox(corrupt), null);
  assert.throws(() => prepareBuffiesNotification(corrupt, source(), catalogue), /Saved Buffies/);
  const unsupported = notification(99); unsupported.rewards[0]!.field0 = 99;
  const mixed = { ...first, notifications: [...first.notifications, nativeHex(encodeBuffiesNotification(unsupported))] };
  assert.throws(() => prepareBuffiesNotification(mixed, source(), catalogue), /Unsupported/);
  assert.equal(readBuffiesInbox(null), null); assert.equal(readBuffiesInbox({ ...first, build: 'stale' }), null);
  assert.equal(readBuffiesInbox({ ...first, notifications: [source(), source()] }), null);
  assert.equal(readBuffiesInbox(undefined)?.build, BUFFIES_DELIVERY_BUILD.sha);
});

test('profile acquisition is durable and atomic through reload,quota failure,retry,caller mutation and two tabs; it grants nothing', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), memory = new Map<string, string>(); let fail = false, writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { if (fail) throw new Error('QuotaExceededError'); writes++; memory.set(key, value); },
  } });
  try {
    const store = new ProfileStore(); store.save(); const staleTab = new ProfileStore();
    const before = JSON.stringify(store.value), snapshot = [...memory.entries()]; fail = true;
    await assert.rejects(store.receiveBuffiesNotification(catalogue, nativeBytes(source())), /Could not save/);
    assert.equal(JSON.stringify(store.value), before); assert.deepEqual([...memory.entries()], snapshot);
    fail = false; const bytes = nativeBytes(source()), mutable = structuredClone(catalogue);
    const receiving = store.receiveBuffiesNotification(mutable, bytes); bytes.fill(255); mutable.cards[0].index = -1;
    await receiving;
    const after = { ...store.value }; delete after.buffiesInbox; const prior = JSON.parse(before); delete prior.buffiesInbox;
    assert.deepEqual(after, prior, 'acquisition leaves balances,ownership,free-pull marker,statistics and trophies unchanged');
    assert.equal(preparedBuffiesResults(store.value.buffiesInbox, catalogue)[0].card!.name, catalogue.cards[0].name);
    const count = writes; await store.receiveBuffiesNotification(catalogue, nativeBytes(source())); assert.equal(writes, count);
    const reloaded = new ProfileStore(); assert.deepEqual(reloaded.value.buffiesInbox, store.value.buffiesInbox);
    const durable = [...memory.entries()]; staleTab.value.name = 'Stale tab';
    assert.equal(staleTab.save(), false); assert.equal(staleTab.storageAvailable, false);
    assert.deepEqual([...memory.entries()], durable, 'ordinary stale selection/settings saves cannot overwrite a newly received result');
    await assert.rejects(staleTab.receiveBuffiesNotification(catalogue, nativeBytes(source(1))), /another tab/);
    const records = [notification(1001, 1), notification(1002, 2)];
    await Promise.all(records.map(record => reloaded.receiveBuffiesNotification(catalogue, encodeBuffiesNotification(record))));
    assert.equal(reloaded.value.buffiesInbox!.notifications.length, 3);
    const current = JSON.stringify(reloaded.value); reloaded.save();
    const record = JSON.parse(memory.get('brawlstars.dev.profile.v1')!); record.buffiesInbox.notifications[0] = 'ff'; memory.set('brawlstars.dev.profile.v1', JSON.stringify(record));
    const corrupted = new ProfileStore(); assert.equal(corrupted.value.buffiesInbox, null);
    await assert.rejects(corrupted.receiveBuffiesNotification(catalogue, nativeBytes(source())), /invalid/);
    assert.equal(JSON.stringify(reloaded.value), current);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
