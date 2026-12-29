import type { Camera, Vector3 } from 'three';

export function projectedSpriteRotation(dx: number, dy: number, aspect: number) {
  if (![dx, dy, aspect].every(Number.isFinite) || aspect <= 0) return 0;
  const screenX = dx * aspect;
  if (screenX * screenX + dy * dy <= 1e-12) return 0;
  return Math.atan2(dy, screenX);
}

/** Project a short world-space tangent onto the actual camera, in square pixels.
 * Ground coordinates are (x, z); camera-facing clips use an up-positive screen plane.
 * Reuse the two scratch vectors across calls. */
export function projectMotionRotation(origin: { x: number; y: number; z: number }, dx: number, dy: number, dz: number,
  camera: Camera, start: Vector3, end: Vector3, fallback = 0): number {
  const length = Math.hypot(dx, dy, dz);
  if (![origin.x, origin.y, origin.z, length].every(Number.isFinite) || length <= 1e-9) return fallback;
  const scale = 0.1 / length;
  start.set(origin.x, origin.y, origin.z).project(camera);
  end.set(origin.x + dx * scale, origin.y + dy * scale, origin.z + dz * scale).project(camera);
  const x = end.x - start.x, y = end.y - start.y;
  const projection = camera.projectionMatrix.elements;
  const aspect = Math.abs(projection[5] / projection[0]);
  if (![x, y, aspect].every(Number.isFinite) || aspect <= 0 || (x * aspect) ** 2 + y ** 2 <= 1e-12) return fallback;
  return projectedSpriteRotation(x, y, aspect);
}

/** The inherited particle basis is down-positive. Preserve authored spin and
 * forward-axis bias, while replacing its world heading with projected heading. */
export function inheritedBillboardDegrees(screenRadians: number, authoredDegrees: number): number {
  return authoredDegrees - screenRadians * 180 / Math.PI;
}
