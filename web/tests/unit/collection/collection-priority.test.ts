import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCollectionPriorityPasses, compareNativeQuestPriority, deriveNativeQuestPriorityCounts } from '../../../src/ui/collection/collection-priority';

test('native quest comparator follows its branch and tie rules', () => {
  const compare = (a: [number, number], b: [number, number]) => compareNativeQuestPriority({ count24: a[0], count28: a[1] }, { count24: b[0], count28: b[1] });
  assert.ok(compare([2, 1], [1, 8]) < 0, 'when both totals reach three, count24 wins over the larger total');
  assert.equal(compare([1, 2], [1, 8]), 0, 'larger totals do not break ties after both reach three');
  assert.ok(compare([1, 2], [1, 1]) < 0, 'otherwise larger total wins');
  assert.ok(compare([2, 1], [1, 2]) < 0, 'equal totals use count24');
  assert.ok(compare([1, 1], [2, 0]) > 0, 'equal totals use count24 in descending order');
  assert.equal(compare([0, 0], [0, 0]), 0);
});

test('quest counts require a complete source and retain input order for ties', () => {
  assert.equal(deriveNativeQuestPriorityCounts(null), null);
  assert.equal(deriveNativeQuestPriorityCounts({ complete: true, records: [] })?.size, 0);
  assert.throws(() => deriveNativeQuestPriorityCounts({ complete: true, records: [{ brawlerIds: ['shelly'], status153: 256 }] }), /status byte/);
  const records = [
    { brawlerIds: ['shelly', 'nita'], status153: 1 },
    { brawlerIds: ['shelly'], status153: 0 },
    { brawlerIds: ['shelly'], status153: 1 },
  ];
  const counts = deriveNativeQuestPriorityCounts({ complete: true, records });
  assert.deepEqual(counts?.get('shelly'), { count24: 2, count28: 1 });
  assert.deepEqual(counts?.get('nita'), { count24: 1, count28: 0 });
  const rows = [{ id: 'first' }, { id: 'second' }, { id: 'third' }];
  const ties = new Map(rows.map(row => [row.id, { count24: 0, count28: 0 }]));
  assert.deepEqual(applyCollectionPriorityPasses(rows, { questsEnabled: true, favoritesEnabled: false, favoriteBrawlerIds: [] }, ties), rows);
});

test('unknown quests preserve base order; stable favorites pass keeps every card', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const noCounts = applyCollectionPriorityPasses(rows, { questsEnabled: true, favoritesEnabled: false, favoriteBrawlerIds: [] }, null);
  assert.deepEqual(noCounts, rows);
  const favorites = applyCollectionPriorityPasses(rows, { questsEnabled: false, favoritesEnabled: true, favoriteBrawlerIds: ['c', 'a', 'missing'] }, null);
  assert.deepEqual(favorites.map(row => row.id), ['a', 'c', 'b', 'd']);
  assert.equal(favorites.length, rows.length);
  const ordered = applyCollectionPriorityPasses(rows, { questsEnabled: true, favoritesEnabled: true, favoriteBrawlerIds: ['d'] }, new Map([
    ['a', { count24: 1, count28: 2 }], ['b', { count24: 1, count28: 1 }], ['c', { count24: 1, count28: 2 }], ['d', { count24: 0, count28: 0 }],
  ]));
  assert.deepEqual(ordered.map(row => row.id), ['d', 'a', 'c', 'b']);
});
