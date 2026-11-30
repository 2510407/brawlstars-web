import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { BrawlerData } from '../../../src/game/core/types';
import { compareCatalogueCollection } from '../../../src/ui/collection/current-collection-sort';

interface CollectionSortKey { score: number; rarity: number; sortOrder: number }
const compare = (a: CollectionSortKey, b: CollectionSortKey, descending: boolean) => compareCatalogueCollection(
  { ...a, trophies: a.score, name: '' }, { ...b, trophies: b.score, name: '' }, descending ? 2 : 3);

const oracle = JSON.parse(readFileSync('../research/native/brawler-selector-audit/sorting/root-followup/native-results.json', 'utf8')) as {
  status: string; cases: { left: CollectionSortKey; right: CollectionSortKey; descending: boolean; less: boolean }[];
};

test('collection score ordering matches all bounded ARM64 comparator results', () => {
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.cases.length, 22);
  for (const row of oracle.cases) {
    assert.equal(compare(row.left, row.right, row.descending) < 0, row.less, JSON.stringify(row));
  }
});

test('real roster uses rarity and source SortOrder instead of English alphabet for ties', () => {
  const roster = (JSON.parse(readFileSync('public/assets/game-data.json', 'utf8')) as { roster: BrawlerData[] }).roster;
  const before = JSON.stringify(roster);
  assert.ok(roster.every(b => Number.isInteger(b.order) && Number.isInteger(b.rarityIndex)));
  assert.equal(new Set(roster.map(b => `${b.rarityIndex}/${b.order}`)).size, 111, 'all local tie-break keys are distinct');
  const key = (b: BrawlerData) => ({ score: 0, rarity: b.rarityIndex!, sortOrder: b.order! });
  for (const descending of [true, false]) {
    const sorted = [...roster].sort((a, b) => compare(key(a), key(b), descending));
    assert.deepEqual(sorted.slice(0, 5).map(b => b.id), ['shelly', 'nita', 'colt', 'bull', 'brock']);
  }
  assert.equal(JSON.stringify(roster), before);
});
