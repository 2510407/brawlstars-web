import { Vector3 } from 'three';
import VALUES from './particle-simulation-values.json';
import { PARTICLE_SOURCE } from './particle-source';

export const PARTICLE_SIMULATION = VALUES;
const f = Math.fround;
export type ParticleWordSource = () => number;
export interface ParticlePosition { position: Vector3; previousPosition: Vector3 }
const unit = (word: number) => f(f(word)*PARTICLE_SOURCE.rngUnit);
const signed = (word: number) => f(f(f(word)*f(PARTICLE_SOURCE.rngUnit*2))-1);
const interpolate = (a: number,b: number,word: number) => f(f(b-a)*unit(word)+f(a));
const sineCosine = (radians: number) => [f(Math.sin(radians)),f(Math.cos(radians))] as const;

export class NativeParticleClock {
  debt = 0;
  elapsed = 0;
  advance(delta: number,step: (elapsed: number,dt: number) => void) {
    if (!Number.isFinite(delta) || delta<0) throw new Error('Invalid particle frame delta');
    this.debt=f(this.debt+f(Math.min(delta,VALUES.maximumFrameDelta)));
    while (this.debt>0) {
      this.debt=f(this.debt-VALUES.step);
      step(this.elapsed,VALUES.step);
      this.elapsed=f(this.elapsed+VALUES.step);
    }
  }
}

export function nativeVerletStep(p: ParticlePosition,gravity: readonly number[],mass: number) {
  if (!(mass>0) || ![mass,...gravity,...p.position.toArray(),...p.previousPosition.toArray()].every(Number.isFinite)) throw new Error('Invalid native Verlet snapshot');
  nativeVerletForceStep(p,gravity.map(value=>f(f(value)*f(mass))),mass);
}

export function nativeVerletForceStep(p: ParticlePosition,force: readonly number[],mass: number,componentForce?:readonly number[]) {
  if (!(mass>0) || force.length!==3 || componentForce&&componentForce.length!==3 || ![mass,...force,...componentForce??[],...p.position.toArray(),...p.previousPosition.toArray()].every(Number.isFinite)) throw new Error('Invalid native Verlet force snapshot');
  const factor=f(f(VALUES.step*VALUES.step)/f(mass));
  const current=p.position.toArray();
  p.position.set(...current.map((value,i) => {
    const base=f(f(f(value+value)-p.previousPosition.getComponent(i))+f(f(force[i])*factor));
    return componentForce?f(f(componentForce[i])*factor+base):base;
  }) as [number,number,number]);
  p.previousPosition.fromArray(current);
}

export function nativeFollowPoint(p: ParticlePosition,point: Vector3) {
  const next=new Vector3(f(point.x),f(point.y),f(point.z));
  if(!p.position.equals(next)){p.previousPosition.copy(p.position);p.position.copy(next);}
}

export function nativeDeceleration(p: ParticlePosition,deceleration: readonly number[]) {
  const delta=p.position.toArray().map((v,i)=>f(v-p.previousPosition.getComponent(i)));
  let weighted=delta.map((v,i)=>f(v*f(deceleration[i])));
  const length=f(f(f(weighted[0]*weighted[0])+f(weighted[1]*weighted[1]))+f(weighted[2]*weighted[2]));
  if(length>VALUES.normalizationThreshold){const inverse=f(1/f(Math.sqrt(length)));weighted=weighted.map(v=>f(v*inverse));}
  const dtSquared=f(VALUES.step*VALUES.step);
  p.previousPosition.set(...delta.map((value,i)=>{
    const amount=f(f(deceleration[i])*dtSquared);
    let next=i===2?f(value-f(amount*weighted[i])):f(value-amount*weighted[i]);
    if((value<0)!==(next<0))next=0;
    return f(p.position.getComponent(i)-next);
  }) as [number,number,number]);
}

export function nativeGround(p: ParticlePosition,bounciness: number,friction: number,simple = false) {
  if(p.position.z>=0)return;
  if(simple){p.position.z=0;return;}
  const bounce=-f(bounciness),retain=f(1-f(friction));
  p.position.z=f(p.position.z*bounce);p.previousPosition.z=f(p.previousPosition.z*bounce);
  p.previousPosition.x=f(f(p.previousPosition.x*retain)+p.position.x*f(friction));
  p.previousPosition.y=f(f(p.previousPosition.y*retain)+p.position.y*f(friction));
}

export function nativeSpawnLocation(p: ParticlePosition,shape: number,minimum: number,maximum: number,word: ParticleWordSource) {
  if(shape===0)return;
  if(shape!==1&&shape!==2)throw new Error(`Invalid native spawn shape ${shape}`);
  const [sin,cos]=sineCosine(f(f(word())*VALUES.turnPerWord));
  let x=cos,y=sin,z=0;
  if(shape===2){const [sin2,cos2]=sineCosine(f(f(word())*VALUES.turnPerWord));x=f(cos2*cos);y=f(cos2*sin);z=sin2;}
  const radius=interpolate(f(minimum),f(maximum),word());
  const delta=[f(x*radius),f(y*radius),f(z*radius)];
  for(let i=0;i<3;i++){p.position.setComponent(i,f(p.position.getComponent(i)+delta[i]));p.previousPosition.setComponent(i,f(p.previousPosition.getComponent(i)+delta[i]));}
}

export interface NativePlanar {
  minimumAngle: number; maximumAngle: number; randomAngle: boolean; ordinal: number; capacity: number;
  minimumXY: number; maximumXY: number; minimumZ: number; maximumZ: number; minimum: number; maximum: number;
}
export function nativeSpawnPlanar(p: ParticlePosition,spec: NativePlanar,word: ParticleWordSource) {
  const range=f(f(spec.maximumAngle)-f(spec.minimumAngle));
  let offset: number;
  if(spec.randomAngle)offset=f(range*unit(word()));
  else {
    const intervals=Math.trunc(range),count=intervals>=0&&intervals<=1?1:intervals;
    if(!Number.isSafeInteger(spec.capacity)||spec.capacity<=0||count===0)throw new Error('Invalid native planar capacity');
    offset=Math.trunc(Math.imul(spec.ordinal,count)/spec.capacity)%count;
  }
  const xy=interpolate(f(spec.minimumXY),f(spec.maximumXY),word());
  const z=interpolate(f(spec.minimumZ),f(spec.maximumZ),word());
  const bearing=f(f(f(spec.minimumAngle)+offset)*VALUES.radiansPerDegree);
  const radius=interpolate(f(spec.minimum),f(spec.maximum),word()),[sin,cos]=sineCosine(bearing);
  p.position.x=f(p.position.x+cos*radius);p.position.y=f(p.position.y+sin*radius);
  const span=f(VALUES.step*xy);
  p.previousPosition.set(f(p.position.x-cos*span),f(p.position.y-sin*span),f(p.position.z-VALUES.step*z));
  return bearing;
}

export function nativeSpawnVelocity(p: ParticlePosition,velocity: readonly number[],jitter: readonly number[],word: ParticleWordSource) {
  const words=[word(),word(),word()];
  for(let i=0;i<3;i++){
    const amount=f(f(jitter[i])*-VALUES.velocityJitterScale),noise=signed(words[i]);
    const reversed=f(-f(velocity[i])+amount*noise);
    const next=i===2?f(p.previousPosition.z+f(reversed*VALUES.step)):f(p.previousPosition.getComponent(i)+reversed*VALUES.step);
    p.previousPosition.setComponent(i,next);
  }
}

function cross(a: readonly number[],b: readonly number[]) {
  return [f(a[1]*b[2]-f(a[2]*b[1])),f(a[2]*b[0]-f(a[0]*b[2])),f(a[0]*b[1]-f(a[1]*b[0]))];
}
function normalize(value: number[]) {
  const length=f(value[2]*value[2]+f(value[1]*value[1]+f(value[0]*value[0])));
  if(length<=VALUES.normalizationThreshold)return value;
  const inverse=f(1/f(Math.sqrt(length)));return value.map(v=>f(v*inverse));
}
export function nativeSpawnCone(p: ParticlePosition,direction: readonly number[],angle: number,speed: number,jitter: number,word: ParticleWordSource) {
  const velocity=f(signed(word())*f(jitter)+f(speed)),d=normalize(direction.map(f));
  const difference=f(f(d[1]*d[1]+f(f(1-d[0])*f(1-d[0])))+f(d[2]*d[2]));
  const auxiliary=difference<VALUES.coneBasisThreshold?[0,1,0]:[1,0,0];
  const u=normalize(cross(d,auxiliary)),w=cross(d,u);
  const minimum=f(Math.cos(f(f(angle)*VALUES.halfRadiansPerDegree)));
  const bearing=f(f(word())*VALUES.turnPerWord),r=f(word());
  const cosine=f(f(PARTICLE_SOURCE.rngUnit-f(minimum*PARTICLE_SOURCE.rngUnit))*r+minimum);
  const sine=f(Math.sqrt(f(1-f(cosine*cosine)))),[sin,cos]=sineCosine(bearing);
  const span=f(VALUES.step*velocity),sCos=f(sine*cos),sSin=f(sine*sin);
  for(let i=0;i<3;i++){
    const a=f(f(cosine*d[i])+f(sCos*u[i])),sample=f(a-sSin*w[i]);
    p.previousPosition.setComponent(i,f(p.previousPosition.getComponent(i)-span*sample));
  }
}
