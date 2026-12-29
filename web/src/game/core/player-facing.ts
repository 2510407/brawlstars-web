import type { Vec } from './types';

/** Movement controls choose a facing only when no attack/aim owns the heading. */
export function resolvePlayerFacing(previous: number, displacement: Vec, aim: Vec | null, lockedAngle?: number) {
  if (lockedAngle !== undefined && Number.isFinite(lockedAngle)) return lockedAngle;
  if (aim && Math.hypot(aim.x, aim.y) > 0.1) return Math.atan2(aim.y, aim.x);
  if (Math.hypot(displacement.x, displacement.y) > 0.001) return Math.atan2(displacement.y, displacement.x);
  return previous;
}
