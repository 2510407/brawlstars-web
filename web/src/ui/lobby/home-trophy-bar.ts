
export interface HomeTrophyBarFrameInput {
  value: number;
  lower: number;
  upper: number;
  frameCount: number;
  reverse: boolean;
}

export interface HomeTrophyBarFrameResult {
  requestedFrame: number;
}

const INT32_MIN = -0x80000000;
const INT32_MAX = 0x7fffffff;

function int32(value: number, label: string): number {
  if (!Number.isInteger(value) || value < INT32_MIN || value > INT32_MAX) {
    throw new RangeError(`${label} must be a signed int32`);
  }
  return value;
}

const signed32 = (value: number) => value | 0;
const float32 = (value: number) => Math.fround(value);

export function selectHomeTrophyBarFrame(input: HomeTrophyBarFrameInput): HomeTrophyBarFrameResult {
  if (!input || typeof input !== 'object') throw new TypeError('input must be an object');
  const value = int32(input.value, 'value');
  const lower = int32(input.lower, 'lower');
  const upper = int32(input.upper, 'upper');
  if (!Number.isInteger(input.frameCount) || input.frameCount < 1 || input.frameCount > 0x7fff) {
    throw new RangeError('frameCount must be a positive signed 16-bit count');
  }
  if (typeof input.reverse !== 'boolean') throw new TypeError('reverse must be a boolean');

  const last = input.frameCount - 1;
  if (upper <= value) {
    let requestedFrame = Math.trunc(float32(float32(last) + float32(0.5)));
    if (input.reverse) {
      const difference = signed32(last - requestedFrame);
      requestedFrame = difference & ~(difference >> 31);
      if (requestedFrame >= last) requestedFrame = input.frameCount - 1;
    }
    return { requestedFrame };
  }

  const delta = signed32(value - lower);
  const interval = signed32(upper - lower);
  const rawFraction = float32(float32(delta) / float32(interval));
  const upperClamped = rawFraction <= 1 ? rawFraction : 1;
  const fraction = rawFraction >= 0 ? upperClamped : 0;

  let roundedFrame = Math.trunc(float32(fraction * float32(last) + 0.5));
  let frameBase = last;
  if (input.reverse) {
    const difference = signed32(frameBase - roundedFrame);
    roundedFrame = signed32(difference & ~(difference >> 31));
    if (roundedFrame >= frameBase) roundedFrame = input.frameCount - 1;
    frameBase = 0;
  }

  const fallbackFrame = input.reverse ? 1 : input.frameCount - 2;
  const requestedFrame = roundedFrame === frameBase && fraction < 1
    ? fallbackFrame
    : roundedFrame;
  return { requestedFrame };
}
