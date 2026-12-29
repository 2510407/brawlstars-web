import type { Vec } from './types';

/** Movement controls choose a facing only when no attack/aim owns the heading. */
export function resolvePlayerFacing(previous: number, displacement: Vec, aim: Vec | null, lockedAngle?: number) {
  if (aim && Math.hypot(aim.x, aim.y) > 0.1) return Math.atan2(aim.y, aim.x);
  if (lockedAngle !== undefined && Number.isFinite(lockedAngle)) return lockedAngle;
  if (Math.hypot(displacement.x, displacement.y) > 0.001) return Math.atan2(displacement.y, displacement.x);
  return previous;
}

/** Relative stick aim follows the moving origin; absolute pointer aim stays in world space. */
export function resolveAimPoint(origin: Vec, absolute: Vec | null, offset?: Vec | null): Vec | null {
  return offset ? { x: origin.x + offset.x, y: origin.y + offset.y } : absolute;
}
