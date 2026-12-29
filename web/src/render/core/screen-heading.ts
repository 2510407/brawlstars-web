/** Convert an NDC direction to a screen-space angle. The projectile clip's neutral forward axis is +X. */
export function projectedSpriteRotation(dx: number, dy: number, aspect: number) {
  if (![dx, dy, aspect].every(Number.isFinite) || aspect <= 0) return 0;
  const screenX = dx * aspect;
  if (screenX * screenX + dy * dy <= 1e-12) return 0;
  return Math.atan2(dy, screenX);
}
