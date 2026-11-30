import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveHomeTrophyProgress, type HomeTrophyProgressRow } from '../../../src/ui/lobby/home-trophy-progress';

const boundaryRows: readonly HomeTrophyProgressRow[] = [
  { index: 0, threshold: 0 },
  { index: 1, threshold: 1 },
  { index: 2, threshold: 10 },
];

test('threshold boundaries 0, 1, and 10 choose the last reached row and its next index', () => {
  const cases = [
    { total: 0, reachedIndex: 0, nextIndex: 1, ready: false },
    { total: 1, reachedIndex: 1, nextIndex: 2, ready: false },
    { total: 10, reachedIndex: 2, nextIndex: 3, ready: true },
  ] as const;

  for (const item of cases) {
    const result = resolveHomeTrophyProgress({
      rows: boundaryRows,
      total: item.total,
      peak: 0,
      pendingDelta: 0,
      claimedIndex: 1,
    });
    assert.equal(result.displayTrophies, item.total);
    assert.equal(result.effectiveTrophies, item.total);
    assert.equal(result.reachedIndex, item.reachedIndex);
    assert.equal(result.reachedRow, boundaryRows[item.reachedIndex]);
    assert.equal(result.nextRowIndex, item.nextIndex);
    assert.equal(result.nextRow, boundaryRows[item.nextIndex] ?? null);
    assert.equal(result.ready, item.ready);
  }
});

test('an explicit peak above total raises the effective value and reached row', () => {
  const result = resolveHomeTrophyProgress({
    rows: boundaryRows,
    total: 4,
    peak: 10,
    pendingDelta: 0,
    claimedIndex: 1,
  });

  assert.equal(result.displayTrophies, 4);
  assert.equal(result.effectiveTrophies, 10);
  assert.equal(result.reachedIndex, 2);
  assert.equal(result.reachedRow, boundaryRows[2]);
  assert.equal(result.ready, true);
});

test('positive pending delta reduces display total; negative delta is clamped to zero', () => {
  const rows: readonly HomeTrophyProgressRow[] = [
    { index: 0, threshold: 0 },
    { index: 1, threshold: 7 },
    { index: 2, threshold: 8 },
  ];
  const positive = resolveHomeTrophyProgress({
    rows,
    total: 10,
    peak: 0,
    pendingDelta: 3,
    claimedIndex: 0,
  });
  const negative = resolveHomeTrophyProgress({
    rows,
    total: 7,
    peak: 0,
    pendingDelta: -2,
    claimedIndex: 0,
  });

  assert.equal(positive.displayTrophies, 7);
  assert.equal(positive.effectiveTrophies, 7);
  assert.equal(positive.reachedIndex, 1);
  assert.equal(negative.displayTrophies, 7);
  assert.equal(negative.effectiveTrophies, 7);
  assert.equal(negative.reachedIndex, 1);
});

test('empty and sparse row sets preserve -1 reached state and return absent lookups as null', () => {
  const empty = resolveHomeTrophyProgress({
    rows: [],
    total: 0,
    peak: 0,
    pendingDelta: 0,
    claimedIndex: -1,
  });
  assert.equal(empty.reachedIndex, -1);
  assert.equal(empty.reachedRow, null);
  assert.equal(empty.nextRowIndex, 0);
  assert.equal(empty.nextRow, null);
  assert.equal(empty.claimedNextRowIndex, 0);
  assert.equal(empty.claimedNextRow, null);
  assert.equal(empty.ready, false);

  const sparseRows: readonly HomeTrophyProgressRow[] = [
    { index: 1, threshold: 0 },
    { index: 3, threshold: 7 },
  ];
  const sparse = resolveHomeTrophyProgress({
    rows: sparseRows,
    total: 7,
    peak: 0,
    pendingDelta: 0,
    claimedIndex: -1,
  });
  assert.equal(sparse.reachedIndex, 3);
  assert.equal(sparse.reachedRow, sparseRows[1]);
  assert.equal(sparse.nextRowIndex, 4);
  assert.equal(sparse.nextRow, null);
  assert.equal(sparse.claimedNextRowIndex, 0);
  assert.equal(sparse.claimedNextRow, null);
  assert.equal(sparse.ready, true);
});

test('unsorted traversal keeps the last qualifying row while index lookups return the first match', () => {
  const rows: readonly HomeTrophyProgressRow[] = [
    { index: 7, threshold: 10 },
    { index: 3, threshold: 5 },
    { index: 9, threshold: 12 },
    { index: 2, threshold: 1 },
    { index: 8, threshold: 10 },
    { index: 9, threshold: 99 },
    { index: 3, threshold: 99 },
  ];
  const result = resolveHomeTrophyProgress({
    rows,
    total: 10,
    peak: 0,
    pendingDelta: 0,
    claimedIndex: 2,
  });

  assert.equal(result.reachedIndex, 8);
  assert.equal(result.reachedRow, rows[4]);
  assert.equal(result.nextRowIndex, 9);
  assert.equal(result.nextRow, rows[2]);
  assert.equal(result.claimedNextRowIndex, 3);
  assert.equal(result.claimedNextRow, rows[1]);
  assert.equal(result.ready, true);
});

test('signed int32 input validation and native 32-bit wrap are explicit', () => {
  const wrappedRows: readonly HomeTrophyProgressRow[] = [
    { index: -0x80000000, threshold: -0x80000000 },
    { index: 0x7fffffff, threshold: 0x7fffffff },
  ];
  const wrapped = resolveHomeTrophyProgress({
    rows: wrappedRows,
    total: -0x80000000,
    peak: 0,
    pendingDelta: 1,
    claimedIndex: 0x7fffffff,
  });
  assert.equal(wrapped.displayTrophies, 0x7fffffff);
  assert.equal(wrapped.effectiveTrophies, 0x7fffffff);
  assert.equal(wrapped.reachedIndex, 0x7fffffff);
  assert.equal(wrapped.nextRowIndex, -0x80000000);
  assert.equal(wrapped.nextRow, wrappedRows[0]);
  assert.equal(wrapped.claimedNextRowIndex, -0x80000000);
  assert.equal(wrapped.claimedNextRow, wrappedRows[0]);

  assert.throws(() => resolveHomeTrophyProgress({
    rows: [], total: 0x80000000, peak: 0, pendingDelta: 0, claimedIndex: 0,
  }), /total must be a signed 32-bit integer/);
  assert.throws(() => resolveHomeTrophyProgress({
    rows: [{ index: 0, threshold: 0x80000000 }], total: 0, peak: 0, pendingDelta: 0, claimedIndex: 0,
  }), /rows\[0\]\.threshold must be a signed 32-bit integer/);
  assert.throws(() => resolveHomeTrophyProgress({
    rows: null as unknown as HomeTrophyProgressRow[], total: 0, peak: 0, pendingDelta: 0, claimedIndex: 0,
  }), /rows must be an array/);
});
