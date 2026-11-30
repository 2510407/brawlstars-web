import type { Row } from '../../game/core/types';
import { sourceNumber } from '../../game/combat/combat-source';

const SOURCE = { percent: 100, promille: 1000, halfTurn: 180, fullTurn: 360, mirrorStart: 91, mirrorEnd: 269, minimumHorizontalDelta: 0.01 } as const;

export function projectileShadowScale(height: number) {
  const f = Math.fround;
  if (!Number.isFinite(height) || height < 0 || !Number.isFinite(f(height))) throw new RangeError('Projectile shadow height must be a nonnegative float32');
  return Math.min(f(f(Math.sqrt(f(f(height) * f(.7)))) + f(.2)), f(1.5));
}

export function projectileVisualScale(logic: Row, skin: Row, distanceFraction: number) {
  const progress = Math.trunc(Math.max(0, Math.min(1, distanceFraction)) * SOURCE.promille);
  const start = sourceNumber(logic, 'ScaleStart') || SOURCE.percent;
  const end = sourceNumber(logic, 'ScaleEnd') || SOURCE.percent;
  const percent = Math.trunc(end * progress / SOURCE.promille) + Math.trunc(start * (SOURCE.promille - progress) / SOURCE.promille);
  return sourceNumber(skin, 'Scale', SOURCE.percent) * percent / (SOURCE.percent * SOURCE.percent);
}

export function projectileFrameByElevation(horizontalDelta: number, verticalDelta: number, count: number) {
  if (count < 1) throw new Error('Projectile clip has no frames');
  const degrees = Math.trunc(Math.atan2(-Math.max(SOURCE.minimumHorizontalDelta, horizontalDelta), -verticalDelta) * SOURCE.halfTurn / Math.PI + SOURCE.halfTurn);
  return Math.max(0, Math.min(count - 1, Math.trunc(degrees * count / SOURCE.halfTurn)));
}

export function projectileClipTransform(rendering: string, degrees: number, count: number) {
  const angle = (Math.trunc(degrees) % SOURCE.fullTurn + SOURCE.fullTurn) % SOURCE.fullTurn;
  return {
    rotation: rendering === 'Use360Frames' || rendering === 'DoNotRotateClip' ? 0 : degrees * Math.PI / SOURCE.halfTurn,
    verticalSign: rendering === 'UseVerticalMirroring' && angle >= SOURCE.mirrorStart && angle <= SOURCE.mirrorEnd ? -1 : 1,
    directionalFrame: rendering === 'Use360Frames' ? Math.min(count - 1, Math.trunc(angle * count / SOURCE.fullTurn)) : null,
  };
}
