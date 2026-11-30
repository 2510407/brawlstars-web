import { CircleGeometry } from 'three';

export function aimConeGeometry(range: number, halfAngle: number, segments = 32): CircleGeometry {
  if (!Number.isFinite(range) || range <= 0) throw new RangeError('Aim cone range must be positive');
  if (!Number.isFinite(halfAngle) || halfAngle <= 0 || halfAngle >= Math.PI) throw new RangeError('Aim cone half-angle is invalid');
  if (!Number.isSafeInteger(segments) || segments < 1) throw new RangeError('Aim cone segment count must be a positive integer');
  return new CircleGeometry(range, segments, Math.PI / 2 - halfAngle, halfAngle * 2);
}
