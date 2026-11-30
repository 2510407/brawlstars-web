import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  compareCurrentCollection,
  CURRENT_COLLECTION_SORT_ORDER,
  type CurrentCollectionSort,
  type CurrentCollectionSortKey,
} from '../../../src/ui/collection/current-collection-sort';

type OracleCase = {
  comparator: string;
  name: string;
  left: { rarity: number; trophies: number; sortOrder: number };
  right: { rarity: number; trophies: number; sortOrder: number };
  less: boolean;
  expected: boolean;
};

type SortOracle = { cases: OracleCase[]; nativeSortAlgorithmExecuted: boolean };

const oracle = JSON.parse(readFileSync(new URL(
  '../../../../research/native/brawler-selector-audit/current-owner/controls/sort-oracle/native-results.json',
  import.meta.url,
), 'utf8')) as SortOracle;

const sortForComparator: Record<string, CurrentCollectionSort> = {
  'rarity-ascending-sortOrder-ascending': 0,
  'rarity-descending-sortOrder-ascending': 1,
  'trophies-ascending-rarity-ascending-sortOrder-ascending': 3,
  'trophies-descending-rarity-ascending-sortOrder-ascending': 2,
};

function oracleKey(value: OracleCase['left']): CurrentCollectionSortKey {
  return {
    ...value,
    power: 0,
    secondaryPower: 0,
    hasSpecialPower: false,
    rankProgress: 0,
    name: '',
    hasNewStuff: false,
  };
}

test('sort order exposes the native current-collection values', () => {
  assert.deepEqual(CURRENT_COLLECTION_SORT_ORDER, [0, 1, 2, 3, 4, 5, 10, 7, 8, 9]);
});

test('matches all 26 native comparator oracle cases', () => {
  assert.equal(oracle.nativeSortAlgorithmExecuted, false);
  assert.equal(oracle.cases.length, 26);

  for (const item of oracle.cases) {
    const sort = sortForComparator[item.comparator];
    assert.notEqual(sort, undefined, `unmapped oracle comparator: ${item.comparator}`);
    assert.equal(item.less, item.expected, `inconsistent oracle result: ${item.name}`);
    const actual = compareCurrentCollection(oracleKey(item.left), oracleKey(item.right), sort) < 0;
    assert.equal(actual, item.expected, `${item.comparator}: ${item.name}`);
  }
});

test('power modes reverse the numeric power keys while keeping later keys ascending', () => {
  const base: CurrentCollectionSortKey = {
    rarity: 4,
    sortOrder: 0,
    trophies: 0,
    power: 5,
    secondaryPower: 8,
    hasSpecialPower: false,
    rankProgress: 0,
    name: '',
    hasNewStuff: false,
  };

  assert.ok(compareCurrentCollection(base, { ...base, power: 4 }, 5) < 0);
  assert.ok(compareCurrentCollection(base, { ...base, power: 6 }, 10) < 0);
  assert.ok(compareCurrentCollection(base, { ...base, secondaryPower: 7 }, 5) < 0);
  assert.ok(compareCurrentCollection(base, { ...base, secondaryPower: 9 }, 10) < 0);
  assert.ok(compareCurrentCollection({ ...base, hasSpecialPower: true }, base, 5) < 0);
  assert.ok(compareCurrentCollection({ ...base, hasSpecialPower: true }, base, 10) < 0);
  assert.ok(compareCurrentCollection({ ...base, power: 6, rarity: 1 }, { ...base, power: 5, rarity: 9 }, 5) < 0);
});

test('name mode follows strcmp byte order and stops at the first NUL byte', () => {
  const key = (name: string): CurrentCollectionSortKey => ({
    rarity: 0,
    sortOrder: 0,
    trophies: 0,
    power: 0,
    secondaryPower: 0,
    hasSpecialPower: false,
    rankProgress: 0,
    name,
    hasNewStuff: false,
  });

  assert.ok(compareCurrentCollection(key('B'), key('a'), 7) < 0);
  assert.ok(compareCurrentCollection(key('z'), key('é'), 7) < 0);
  assert.equal(compareCurrentCollection(key('a\0z'), key('a\0b'), 7), 0);
});

test('mode 9 compares rarity and sort order only', () => {
  const left: CurrentCollectionSortKey = {
    rarity: 1,
    sortOrder: 2,
    trophies: 999,
    power: 999,
    secondaryPower: 999,
    hasSpecialPower: true,
    rankProgress: 999,
    name: 'z',
    hasNewStuff: true,
  };
  const right = { ...left, trophies: -999, power: -999, secondaryPower: -999, hasSpecialPower: false,
    rankProgress: -999, name: 'a', hasNewStuff: false };

  assert.equal(compareCurrentCollection(left, right, 9), 0);
});
