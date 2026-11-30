export interface TrophyQuickTweenInput {
  start: readonly [number, number, number];
  target: readonly [number, number, number];
  duration: number;
  elapsed: number;
}

export interface TrophyQuickTweenResult {
  position: [number, number, number];
  elapsed: number;
  active: boolean;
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

function vector3(value: readonly [number, number, number], label: string): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new TypeError(`${label} must contain exactly three coordinates`);
  }
  return [
    finiteF32(value[0], `${label}[0]`),
    finiteF32(value[1], `${label}[1]`),
    finiteF32(value[2], `${label}[2]`),
  ];
}

export function stepTrophyQuickTween(
  input: TrophyQuickTweenInput,
  deltaSeconds: number,
): TrophyQuickTweenResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('input must be an object');
  }
  const start = vector3(input.start, 'start');
  const target = vector3(input.target, 'target');
  const duration = finiteF32(input.duration, 'duration');
  const elapsed = finiteF32(input.elapsed, 'elapsed');
  const delta = finiteF32(deltaSeconds, 'deltaSeconds');
  if (duration < 0) {
    throw new RangeError('duration must be non-negative');
  }

  const nextElapsed = Math.fround(elapsed + delta);
  if (nextElapsed >= duration) {
    return { position: target, elapsed: Math.fround(0), active: false };
  }

  const progress = Math.fround(nextElapsed / duration);
  const remaining = Math.fround(Math.fround(1) - progress);
  const eased = Math.fround(1 - remaining * remaining);
  const position = start.map((from, index) => {
    const difference = Math.fround(target[index]! - from);
    return Math.fround(difference * eased + from);
  }) as [number, number, number];

  return { position, elapsed: nextElapsed, active: true };
}
