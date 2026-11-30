import { type Object3D } from 'three';
import { CombatTimeline, type CombatGraph } from '../combat/combat-clip';
import { PARTICLE_INHERIT, setInheritedParticleMatrix, type ParticleContext } from './particle-inherit';
import { PARTICLE_SIMULATION } from './particle-simulation';
import VALUES from './particle-tail-values.json';

export const PARTICLE_TAIL = VALUES;
const f = Math.fround;
type Triple = readonly [number, number, number];

export function nativeParticleClipWidth(graph: CombatGraph, root: number): number {
  const parts = new CombatTimeline(graph, root).sample(0, 0);
  let minimum = Infinity, maximum = -Infinity;
  for (const part of parts) {
    const [a,b,c,d,x] = part.matrix;
    if (part.color[3] === 0 || f(f(a*d)-f(b*c)) === 0) continue;
    for (const command of graph.shapes[part.shape]) for (const vertex of command.vertices) {
      const px=f(f(f(a*vertex[0])+f(c*vertex[1]))+x);
      if (!Number.isFinite(px)) throw new Error('Invalid native particle clip width');
      minimum=Math.min(minimum,px);maximum=Math.max(maximum,px);
    }
  }
  return minimum===Infinity ? 0 : Math.max(0,f(maximum-minimum));
}

export function nativeParticleTailDuration(base: number, jitter: number, unit: number) {
  if (![base,jitter,unit].every(Number.isFinite)) throw new Error('Invalid native particle tail duration');
  base=f(base);jitter=f(jitter);unit=f(unit);
  return base>0 && jitter!==0 ? Math.max(0,f(unit*jitter+base)) : base;
}

export function setParticleTailMatrix(root: Object3D, context: ParticleContext, delta: Triple, age: number, duration: number, width: number, degrees: number, scale: number, stretch: readonly [number,number], ground: boolean): boolean {
  if (![...delta,age,duration,width,degrees,scale,...stretch,...root.position.toArray()].every(Number.isFinite) || age<0 || duration<0 || width<0) throw new Error('Invalid native particle tail snapshot');
  if (delta.every(v=>v===0)) { setInheritedParticleMatrix(root,context,degrees,scale,stretch,ground);return true; }
  const basis=ground?context.ground:context.normal, normal=basis[2];
  const length=f(Math.sqrt(f(f(f(basis[0][0]*basis[0][0])+f(basis[0][1]*basis[0][1]))+f(basis[0][2]*basis[0][2]))));
  if (!(length>0) || !normal.every(Number.isFinite)) throw new Error('Invalid native particle tail basis');
  const measure=f(f(f(width)*f(scale))*f(1/length));
  if (measure===0) return false;
  const direction=delta.map((v,i)=>f(-f(f(v)*PARTICLE_INHERIT.positionScaleNative[i])));
  const squared=f(direction[2]*direction[2]+f(f(direction[0]*direction[0])+f(direction[1]*direction[1])));
  if (squared>VALUES.minimumLengthSquared) { const inverse=f(1/f(Math.sqrt(squared)));for(let i=0;i<3;i++)direction[i]=f(direction[i]*inverse); }
  const [dx,dy,dz]=direction,[nx,ny,nz]=normal;
  const side=[f(dz*ny-f(nz*dy)),f(nz*dx-f(dz*nx)),f(nx*dy-f(ny*dx))];
  const sideSquared=f(side[1]*side[1]+f(side[0]*side[0]+f(side[2]*side[2])));
  if (sideSquared>VALUES.minimumLengthSquared) { const inverse=f(1/f(Math.sqrt(sideSquared)));for(let i=0;i<3;i++)side[i]=f(side[i]*inverse); }
  const span=f(f(Math.min(f(age),f(duration)))*f(1/PARTICLE_SIMULATION.step));
  const segment=delta.map(v=>f(f(v)*span));
  const segmentLength=f(Math.sqrt(f(f(segment[0]*segment[0]+f(segment[1]*segment[1]))+f(segment[2]*segment[2]))));
  const extension=f(f(f(segmentLength*length+measure)*length)/measure);
  const x=direction.map(v=>f(v*extension)) as [number,number,number];
  const y=side.map(v=>f(v*length)) as [number,number,number];
  const selected={ground:[x,y,normal],normal:[x,y,normal]} as ParticleContext;
  const units=PARTICLE_INHERIT.worldUnits;
  root.position.x+=f(-.5*segment[0]);
  root.position.y+=f(-.5*segment[2])*PARTICLE_INHERIT.positionScaleNative[2]/units;
  root.position.z+=f(-.5*segment[1]);
  setInheritedParticleMatrix(root,selected,degrees,scale,stretch,ground);
  return true;
}
