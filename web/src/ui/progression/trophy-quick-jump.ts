export const TROPHY_QUICK_JUMP_EVIDENCE = {
  selectionFixture: {
    source: 'research/native/trophy-world-next-audit/selection-oracle/native-results.json',
    sha256: '77d79660817935e32cd177af4ece35bec8bf9cb0d9cc5539b9338cd826cb4242',
  },
  parentComparison: {
    source: 'research/native/trophy-world-next-audit/kernel/parent-comparison.json',
    sha256: '338a85a0c7c2d74e49117d25ffa82854871d084b4f9e64e9b92a6dcecd83633c',
  },
  kernel: {
    source: 'research/native/trophy-world-next-audit/kernel/selection.py',
    sha256: '1ddf13b38ffe5a40d9fd68ac1e58d512be6c3cc1cbf61c0bc7e9a717f284ebcb',
  },
  clickFixture: {
    source: 'research/native/trophy-world-next-audit/click-oracle/native-fixtures.json',
    sha256: 'ab5f7b1f8566b9be42c5c6ccba2e71e84e67d57658ed3f63c90c1f30ba2b2ec7',
  },
  clickAudit: {
    source: 'research/native/trophy-world-next-audit/click-oracle/source-audit.json',
    sha256: '21e0fb11e26c231b48e0cd89169be6a460e3a4761315e34d2c0e07d7091dc10d',
  },
} as const;

const KIND_MASK_EXCEPT_BIT_1 = 0xffff_fffd;
const SCROLL_FLOOR = 540;

export interface TrophyQuickJumpRecord {
  rawkind: number;
  active: boolean;
  position: number;
  listA: number;
  listB: number;
}

export interface TrophyQuickJumpViewport {
  center: number;
  width: number;
}

export interface TrophyQuickTargetSelection {
  rightIndex: number | null;
  leftIndex: number | null;
  viewportLeft: number;
  viewportRight: number;
  leftVisible: boolean;
  rightVisible: boolean;
}

export interface TrophyRoadInterval {
  start: number;
  end: number;
}

export interface TrophyQuickScrollCall {
  destinationX: number;
  duration: number;
}

export interface TrophyQuickJumpPlan {
  currentSegmentIndex: number;
  targetSegmentIndex: number;
  crossesMoreThanOneSegment: boolean;
  stagingCall: TrophyQuickScrollCall | null;
  stagingUpdateDelta: number | null;
  finalCall: TrophyQuickScrollCall;
}

function finiteF32(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number`);
  }
  const rounded = Math.fround(value);
  if (!Number.isFinite(rounded)) {
    throw new RangeError(`${label} must fit in a finite float32 value`);
  }
  return rounded;
}

function nonNegativeInteger(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer`);
  }
}

function assertRecord(value: TrophyQuickJumpRecord, index: number): void {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`records[${index}] must be a record`);
  }
  if (!Number.isInteger(value.rawkind) || value.rawkind < 0 || value.rawkind > 0xffff_ffff) {
    throw new RangeError(`records[${index}].rawkind must be an unsigned 32-bit integer`);
  }
  if (typeof value.active !== 'boolean') {
    throw new TypeError(`records[${index}].active must be a boolean`);
  }
  finiteF32(value.position, `records[${index}].position`);
  nonNegativeInteger(value.listA, `records[${index}].listA`);
  nonNegativeInteger(value.listB, `records[${index}].listB`);
}

function assertIntervals(intervals: readonly TrophyRoadInterval[]): void {
  if (!Array.isArray(intervals)) {
    throw new TypeError('intervals must be an array');
  }
  intervals.forEach((interval, index) => {
    if (interval === null || typeof interval !== 'object' || Array.isArray(interval)) {
      throw new TypeError(`intervals[${index}] must be an interval`);
    }
    finiteF32(interval.start, `intervals[${index}].start`);
    finiteF32(interval.end, `intervals[${index}].end`);
  });
}

export function selectTrophyQuickTargets(
  records: readonly TrophyQuickJumpRecord[],
  viewport: TrophyQuickJumpViewport,
  rightOverlayVisible = false,
): TrophyQuickTargetSelection {
  if (!Array.isArray(records)) {
    throw new TypeError('records must be an array');
  }
  if (viewport === null || typeof viewport !== 'object' || Array.isArray(viewport)) {
    throw new TypeError('viewport must be an object');
  }
  const center = finiteF32(viewport.center, 'viewport.center');
  const width = finiteF32(viewport.width, 'viewport.width');
  if (width < 0) {
    throw new RangeError('viewport.width must be non-negative');
  }
  if (typeof rightOverlayVisible !== 'boolean') {
    throw new TypeError('rightOverlayVisible must be a boolean');
  }
  records.forEach(assertRecord);

  const halfWidth = Math.fround(width * Math.fround(0.5));
  const viewportLeft = Math.fround(center - halfWidth);
  const viewportRight = Math.fround(center + halfWidth);
  let rightIndex: number | null = null;
  let leftIndex: number | null = null;

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]!;
    if (!record.active) continue;

    const kindMaskNonzero = (record.rawkind & KIND_MASK_EXCEPT_BIT_1) !== 0;
    const kindNonzero = record.rawkind !== 0;
    const position = Math.fround(record.position);

    const rightEligible = (kindMaskNonzero || record.listB > 0) && kindNonzero;
    if (rightEligible && position > viewportRight &&
      (rightIndex === null || position < Math.fround(records[rightIndex]!.position))) {
      rightIndex = index;
    }

    const leftEligible = (kindMaskNonzero || record.listA > 0) && record.rawkind === 1;
    if (leftEligible && position < viewportLeft &&
      (leftIndex === null || position > Math.fround(records[leftIndex]!.position))) {
      leftIndex = index;
    }
  }

  return {
    rightIndex,
    leftIndex,
    viewportLeft,
    viewportRight,
    leftVisible: leftIndex !== null,
    rightVisible: rightIndex !== null && !rightOverlayVisible,
  };
}

function segmentIndex(position: number, intervals: readonly TrophyRoadInterval[]): number {
  let index = 0;
  for (let current = 0; current < intervals.length; current += 1) {
    const interval = intervals[current]!;
    if (Math.fround(interval.end) > position && Math.fround(interval.start) <= position) {
      index = current;
    }
  }
  return index;
}

export function planTrophyQuickJump(
  current: number,
  target: number,
  width: number,
  intervals: readonly TrophyRoadInterval[],
): TrophyQuickJumpPlan {
  const currentPosition = finiteF32(current, 'current');
  const targetPosition = finiteF32(target, 'target');
  const viewportWidth = finiteF32(width, 'width');
  if (viewportWidth < 0) {
    throw new RangeError('width must be non-negative');
  }
  assertIntervals(intervals);

  const currentSegmentIndex = segmentIndex(currentPosition, intervals);
  const targetSegmentIndex = segmentIndex(targetPosition, intervals);
  const crossesMoreThanOneSegment = Math.abs(targetSegmentIndex - currentSegmentIndex) > 1;
  const delta = Math.fround(Math.abs(Math.fround(targetPosition - currentPosition)));

  let stagingCall: TrophyQuickScrollCall | null = null;
  let stagingUpdateDelta: number | null = null;
  if (crossesMoreThanOneSegment && delta > viewportWidth) {
    let stagingX: number;
    if (currentPosition < targetPosition) {
      const targetMinus200 = Math.fround(targetPosition - Math.fround(200));
      stagingX = Math.max(currentPosition, targetMinus200);
    } else if (currentPosition > targetPosition) {
      const halfWidth = Math.fround(viewportWidth * Math.fround(0.5));
      const offset = halfWidth <= targetPosition
        ? Math.fround(200)
        : Math.fround(Math.fround(Math.fround(200) - targetPosition) + halfWidth);
      const limit = Math.fround(offset + targetPosition);
      stagingX = Math.min(currentPosition, limit);
    } else {
      stagingX = currentPosition;
    }
    stagingCall = { destinationX: Math.fround(Math.max(SCROLL_FLOOR, stagingX)), duration: 0 };
    stagingUpdateDelta = Math.fround(0.001);
  }

  return {
    currentSegmentIndex,
    targetSegmentIndex,
    crossesMoreThanOneSegment,
    stagingCall,
    stagingUpdateDelta,
    finalCall: { destinationX: Math.fround(Math.max(SCROLL_FLOOR, targetPosition)), duration: Math.fround(1.5) },
  };
}
