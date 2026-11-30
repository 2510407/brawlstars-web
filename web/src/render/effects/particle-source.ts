import { type Object3D } from 'three';
import VALUES from './particle-source-values.json';

export const PARTICLE_SOURCE = VALUES;
const POLICY = { maximumEmissionsPerStep: 256 } as const;
const f = Math.fround;

export class NativeSpawnRate {
  accumulator = 0;
  jitterOffset = 0;
  limited = false;
  advance(elapsed: number, dt: number, duration: number, infinite: boolean, rate: number, jitter: number, random: () => number, multiplier = 1) {
    elapsed = f(elapsed); dt = f(dt); duration = f(duration);
    let span = dt;
    if (infinite) { if (elapsed < 0) return 0; }
    else {
      span = f(Math.min(f(duration - elapsed), dt) - Math.max(-elapsed, 0));
      if (span <= 0) return 0;
    }
    rate = f(f(rate) * f(multiplier)); jitter = f(jitter);
    if (![span, rate, jitter].every(Number.isFinite) || rate < 0) throw new Error('Invalid native SpawnRate input');
    this.accumulator = f(this.accumulator + span);
    if (rate === 0 || this.accumulator <= -this.jitterOffset) return 0;
    const period = f(1 / rate);
    let count = 0;
    do {
      this.accumulator = f(f(this.accumulator - period) - this.jitterOffset);
      this.jitterOffset = f(f(period * f(random())) * jitter);
      count++;
      if (count >= POLICY.maximumEmissionsPerStep && this.accumulator > -this.jitterOffset) {
        this.limited = true; break;
      }
    } while (this.accumulator > -this.jitterOffset);
    return count;
  }
  reset() { this.accumulator = this.jitterOffset = 0; this.limited = false; }
}

export function nativeEmitterDuration(duration: number, jitter: number, random: () => number) {
  return Math.max(0, f(f(duration) + f(random()) * f(jitter)));
}

export function setWorldParticleMatrix(root: Object3D, degrees: number, scale: number, stretch: readonly [number, number]) {
  if (![degrees, scale, ...stretch, ...root.position.toArray()].every(Number.isFinite)) throw new Error('Invalid WORLD particle transform');
  const radians = f(f(degrees) * VALUES.radiansPerDegree);
  const sine = f(Math.sin(radians)), cosine = f(Math.cos(radians));
  const sx = f(stretch[0] * scale), sy = f(stretch[1] * scale);
  const a = f(cosine * sx), b = f(sine * sy), c = f(-sine * sx), d = f(cosine * sy);
  const [x, y, z] = VALUES.worldColumns;
  const units = VALUES.worldUnits;
  root.matrix.set(
    (x[0]*a+y[0]*b)/units, (-x[0]*c-y[0]*d)/units, z[0]*scale/units, root.position.x,
    (x[2]*a+y[2]*b)/units, (-x[2]*c-y[2]*d)/units, z[2]*scale/units, root.position.y,
    (-x[1]*a-y[1]*b)/units, (x[1]*c+y[1]*d)/units, -z[1]*scale/units, root.position.z,
    0, 0, 0, 1,
  );
  root.matrixAutoUpdate = false;
  root.matrixWorldNeedsUpdate = true;
}
