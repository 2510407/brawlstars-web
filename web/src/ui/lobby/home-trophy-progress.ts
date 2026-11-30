
export interface HomeTrophyProgressRow {
  index: number;
  threshold: number;
}

export interface HomeTrophyProgressInput {
  rows: readonly HomeTrophyProgressRow[];
  total: number;
  peak: number;
  pendingDelta: number;
  claimedIndex: number;
}

export interface HomeTrophyProgressResult {
  displayTrophies: number;
  effectiveTrophies: number;
  reachedIndex: number;
  reachedRow: HomeTrophyProgressRow | null;
  nextRowIndex: number;
  nextRow: HomeTrophyProgressRow | null;
  claimedNextRowIndex: number;
  claimedNextRow: HomeTrophyProgressRow | null;
  ready: boolean;
}

const INT32_MIN = -0x80000000;
const INT32_MAX = 0x7fffffff;

function requireInt32(value: number, name: string): number {
  if (!Number.isInteger(value) || value < INT32_MIN || value > INT32_MAX) {
    throw new RangeError(`${name} must be a signed 32-bit integer`);
  }
  return value;
}

function wrapInt32(value: number): number {
  return value | 0;
}

export function resolveHomeTrophyProgress(input: HomeTrophyProgressInput): HomeTrophyProgressResult {
  if (input === null || typeof input !== 'object') {
    throw new TypeError('input must be an object');
  }
  if (!Array.isArray(input.rows)) {
    throw new TypeError('rows must be an array');
  }

  const total = requireInt32(input.total, 'total');
  const peak = requireInt32(input.peak, 'peak');
  const pendingDelta = requireInt32(input.pendingDelta, 'pendingDelta');
  const claimedIndex = requireInt32(input.claimedIndex, 'claimedIndex');
  for (let position = 0; position < input.rows.length; position++) {
    const row = input.rows[position];
    if (row === null || typeof row !== 'object') {
      throw new TypeError(`rows[${position}] must be an object`);
    }
    requireInt32(row.index, `rows[${position}].index`);
    requireInt32(row.threshold, `rows[${position}].threshold`);
  }

  const displayTrophies = wrapInt32(total - Math.max(pendingDelta, 0));
  const effectiveTrophies = Math.max(displayTrophies, peak);

  let reachedIndex = -1;
  let reachedRow: HomeTrophyProgressRow | null = null;
  for (const row of input.rows) {
    if (row.threshold <= effectiveTrophies) {
      reachedIndex = row.index;
      reachedRow = row;
    }
  }

  const nextRowIndex = wrapInt32(reachedIndex + 1);
  const claimedNextRowIndex = wrapInt32(claimedIndex + 1);
  const nextRow = input.rows.find(row => row.index === nextRowIndex) ?? null;
  const claimedNextRow = input.rows.find(row => row.index === claimedNextRowIndex) ?? null;

  return {
    displayTrophies,
    effectiveTrophies,
    reachedIndex,
    reachedRow,
    nextRowIndex,
    nextRow,
    claimedNextRowIndex,
    claimedNextRow,
    ready: reachedIndex > claimedIndex,
  };
}
