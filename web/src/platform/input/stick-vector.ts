import type { Vec } from '../../game/core/types';

/** A radial deadzone followed by full speed, independent of stick travel. */
export function fullSpeedStick(delta: Vec, radius: number, deadzone: number): Vec {
  const length = Math.hypot(delta.x, delta.y);
  if (![length, radius, deadzone].every(Number.isFinite) || radius <= 0 || length === 0) return { x: 0, y: 0 };
  const dead = Math.max(0, Math.min(deadzone, radius * 0.25));
  if (length <= dead) return { x: 0, y: 0 };
  return { x: delta.x / length, y: delta.y / length };
}
