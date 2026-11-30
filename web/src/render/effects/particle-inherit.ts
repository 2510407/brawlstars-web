import { type Camera, type Object3D } from 'three';
import VALUES from './particle-inherit-values.json';
import { PARTICLE_SOURCE } from './particle-source';

export const PARTICLE_INHERIT = VALUES;
const POLICY = { minimumBasisLengthSquared: 1e-12 } as const;
const f = Math.fround;
type Column = readonly [number, number, number];
type Basis = readonly [Column, Column, Column];
export interface ParticleContext { readonly ground: Basis; readonly normal: Basis }
export const PARTICLE_ALTITUDE_SCALE = VALUES.positionScaleNative[2] / VALUES.worldUnits;

export function nativeParticleMotionAngle(dx: number, dy: number, cached: number, degrees: number, positionScale: readonly number[] = VALUES.positionScaleNative) {
  if (![dx, dy, cached, degrees, ...positionScale].every(Number.isFinite)) throw new Error('Invalid particle motion heading');
  dx=f(dx);dy=f(dy);
  const heading=f(f(f(dx*dx)+f(dy*dy))>0 ? Math.atan2(dy,dx) : cached);
  const coefficient=f(positionScale[0]*positionScale[1])<0 ? VALUES.radiansToDegrees : -VALUES.radiansToDegrees;
  return { heading, degrees: f(heading*coefficient+f(f(degrees)+VALUES.angleOffset)) };
}

function basis(x: Column, y: Column): Basis {
  return [x, y, [f(x[1]*y[2]-x[2]*y[1]), f(x[2]*y[0]-x[0]*y[2]), f(x[0]*y[1]-x[1]*y[0])]];
}

export function createParticleContext(camera: Camera, flipped = false): ParticleContext {
  const m = camera.matrixWorldInverse.elements;
  if (!m.every(Number.isFinite)) throw new Error('Invalid particle camera context');
  const size = VALUES.pixelsToNativeWorld, sign = flipped ? -1 : 1;
  const x: Column = [f(f(m[0])*size), f(f(-m[8])*size), f(f(m[4])*size)];
  const y: Column = [f(f(m[1])*-size), f(f(-m[9])*-size), f(f(m[5])*-size)];
  const normal = basis(x, y);
  if (normal[2].reduce((sum, v) => sum+v*v, 0) <= POLICY.minimumBasisLengthSquared) throw new Error('Degenerate particle camera context');
  return { ground: basis([sign*size, 0, 0], [0, -sign*size, 0]), normal };
}

export function setInheritedParticleMatrix(root: Object3D, context: ParticleContext, degrees: number, scale: number, stretch: readonly [number, number], ground: boolean) {
  const [x, y, z] = ground ? context.ground : context.normal;
  if (![degrees, scale, ...stretch, ...x, ...y, ...z, ...root.position.toArray()].every(Number.isFinite)) throw new Error('Invalid INHERIT particle transform');
  const radians = f(f(degrees)*PARTICLE_SOURCE.radiansPerDegree);
  const sine = f(Math.sin(radians)), cosine = f(Math.cos(radians));
  const sx = f(stretch[0]*scale), sy = f(stretch[1]*scale);
  const a=f(cosine*sx), b=f(sine*sy), c=f(-sine*sx), d=f(cosine*sy), units=VALUES.worldUnits;
  root.matrix.set(
    (x[0]*a+y[0]*b)/units, (-x[0]*c-y[0]*d)/units, z[0]*scale/units, root.position.x,
    (x[2]*a+y[2]*b)/units, (-x[2]*c-y[2]*d)/units, z[2]*scale/units, root.position.y,
    (-x[1]*a-y[1]*b)/units, (x[1]*c+y[1]*d)/units, -z[1]*scale/units, root.position.z,
    0, 0, 0, 1,
  );
  root.matrixAutoUpdate = false;
  root.matrixWorldNeedsUpdate = true;
}
