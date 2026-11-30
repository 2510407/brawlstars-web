import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { grantBuffieOwnership, ownedBuffieCards, ownsBuffieValue, readBuffiesOwnership, BUFFIES_OWNERSHIP_BUILD } from '../../../src/platform/progression/buffies-ownership';
import type { BuffiesDeliveryCatalogue } from '../../../src/platform/progression/buffies-delivery';
const load = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const catalogue = load('../public/assets/native/buffies/delivery.json') as BuffiesDeliveryCatalogue;

test('ownership and duplicate grants match693 original ARM64 cases on all99 source cards', () => {
  const fixture = load('../../research/native/buffies-lifecycle/ownership-audit.json');
  assert.equal(fixture.status, 'passed'); assert.equal(fixture.cards, 99); assert.equal(fixture.cases.length, 693);
  for (const row of fixture.cases) {
    const initial = { build: BUFFIES_OWNERSHIP_BUILD.fingerprint, entries: [{ dataId: row.dataId, commodity: row.commodity, value: row.initial }] };
    const saved = JSON.stringify(initial), next = grantBuffieOwnership(initial, row.card, catalogue);
    assert.equal(ownsBuffieValue(row.initial), row.ownedBefore); assert.equal(next.entries[0].value, row.valueAfter);
    assert.deepEqual([...ownedBuffieCards(next, catalogue)], [row.card]);
    assert.equal(grantBuffieOwnership(next, row.card, catalogue).entries[0].value, row.repeatValue);
    assert.equal(JSON.stringify(initial), saved);
  }
});

test('ownership rejects whole foreign,duplicate,misclassified and invalid commodity snapshots', () => {
  const good = grantBuffieOwnership(undefined, catalogue.cards[0].name, catalogue), value = good.entries[0];
  for (const snapshot of [null, { ...good, build: 'stale' }, { ...good, entries: [value, value] }, { ...good, entries: [{ ...value, commodity: 0 }] },
    { ...good, entries: [{ ...value, dataId: -1 }] }, ...[NaN, Infinity, 0x80000000, -0x80000001, 1.5].map(n => ({ ...good, entries: [{ ...value, value: n }] }))]) {
    assert.throws(() => readBuffiesOwnership(snapshot, catalogue));
  }
  assert.deepEqual([...ownedBuffieCards(undefined, catalogue)], []);
  assert.throws(() => grantBuffieOwnership(good, 'unresolved', catalogue));
  const stale = structuredClone(catalogue); stale.build.version = '70.648';
  assert.throws(() => readBuffiesOwnership(undefined, stale), /different build/);
});
