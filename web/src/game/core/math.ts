import type { Vec } from './types';

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const direction = (a: Vec, b: Vec) => Math.atan2(b.y - a.y, b.x - a.x);
export const number = (value: string | undefined, fallback = 0) => value && Number.isFinite(Number(value)) ? Number(value) : fallback;
export function nearestPoint<T extends Vec>(origin: Vec, points: readonly T[], accepts: (point: T) => boolean = () => true): T | undefined {
  let nearest: T | undefined;
  let best = Infinity;
  for (const point of points) {
    if (!accepts(point)) continue;
    const dx = point.x - origin.x, dy = point.y - origin.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < best) { nearest = point; best = distanceSquared; }
  }
  return nearest;
}
export function randomGenerator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function segmentDistance(point: Vec, a: Vec, b: Vec) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
}

export function segmentCircleContact(point: Vec, radius: number, a: Vec, b: Vec): number | null {
  const x = a.x - point.x, y = a.y - point.y, dx = b.x - a.x, dy = b.y - a.y;
  const c = x * x + y * y - radius * radius;
  if (c <= 0) return 0;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return null;
  const projection = x * dx + y * dy, discriminant = projection * projection - lengthSquared * c;
  if (discriminant < 0) return null;
  const t = (-projection - Math.sqrt(discriminant)) / lengthSquared;
  return t >= 0 && t <= 1 ? t : null;
}
