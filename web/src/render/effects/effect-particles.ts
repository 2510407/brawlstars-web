import { Vector3 } from 'three';
import { nativeParticleRibbonState, sampleCurve, type Curve, type EmitterComponent, type NativeEmitter, type Triple } from './effects-source';
import { NativeSpawnRate, nativeEmitterDuration, PARTICLE_SOURCE } from './particle-source';
import { nativeBurstCount, nativeBurstDuration, nativeBurstTable, nativeEmissionAllowed, nativeEmitterPhase, PARTICLE_EMISSION, type NativeBurstEntry } from './particle-emission';
import { NativeParticleClock, nativeDeceleration, nativeFollowPoint, nativeGround, nativeSpawnCone, nativeSpawnLocation, nativeSpawnPlanar, nativeSpawnVelocity, nativeVerletStep, nativeVerletForceStep, PARTICLE_SIMULATION } from './particle-simulation';
import {nativeCurlForce} from './particle-curl';
import { PARTICLE_ALTITUDE_SCALE } from './particle-inherit';

const POLICY = { maximumParticles: 256, maximumWord: 0xffffffff } as const;
const f = Math.fround;
const Z = new Vector3(0, 0, 1);
export interface EffectParticle {
  id: number; age: number; life: number; position: Vector3; velocity: Vector3; origin: Vector3; clipIndex: number;
  angleJitter: number; spinJitter: number; scaleJitter: number; previousPosition: Vector3; heading: number; ordinal: number; rotation: number; jitterUnits: [number,number,number,number];
}
const scalar = (component: EmitterComponent, field: string, t: number, fallback = 0) => component[field] === undefined ? fallback : sampleCurve(component[field] as Curve<number>, t);
const vector = (component: EmitterComponent, field: string, t: number): Triple => component[field] === undefined ? [0, 0, 0] : sampleCurve(component[field] as Curve<Triple>, t);

export class EffectParticles {
  readonly particles: EffectParticle[] = [];
  readonly components: EmitterComponent[];
  readonly unresolved = new Set<string>();
  private readonly curls:EmitterComponent[];
  private readonly curlSignature:string;
  private nextId = 0;
  private spawnOrdinal = 0;
  private cycleTime = 0;
  private cycleDuration = 0;
  private infinite = false;
  private lastTime = 0;
  private readonly clock = new NativeParticleClock();
  private readonly rates = new Map<number, NativeSpawnRate>();
  private readonly durations = new Map<number, number>();
  private readonly bursts = new Map<number, readonly NativeBurstEntry[]>();
  private readonly scratch = new Vector3();
  private readonly frameOrigin = new Vector3();
  constructor(readonly source: NativeEmitter, private readonly random = Math.random, private readonly rendererRandom = random, private readonly durationLimit = PARTICLE_EMISSION.defaultDurationLimit, private readonly componentScale = 1) {
    if(!Number.isFinite(componentScale)||componentScale<=0)throw new Error('Invalid particle component scale');
    this.components = source.emitter.components ?? [];
    this.curls=this.components.filter(component=>component.__class==='CurlNoise');
    this.curlSignature=JSON.stringify(this.curls);
    for(const component of this.curls)if(!Object.hasOwn(component,'frequency')||!Object.hasOwn(component,'strength'))throw new Error('Unresolved native CurlNoise source fields');
    if (source.emitterDataVersion !== 2) this.unresolved.add(`emitter version ${source.emitterDataVersion}`);
    for (const [index, component] of this.components.entries()) {
      if (component.__class === 'SpawnBurst') this.bursts.set(index, nativeBurstTable((component.bursts ?? []) as NativeBurstEntry[]));
      if (!['SpawnRate', 'SpawnBurst', 'SpawnLocation', 'SpawnPlanar', 'SpawnCone', 'Ground', 'SimpleGround', 'Deceleration', 'SpawnVelocityComponent', 'CurlNoise'].includes(component.__class)) this.unresolved.add(`component ${component.__class}`);
    }
    this.resetComponents();
    if (nativeParticleRibbonState(source.render)==='unresolved') this.unresolved.add(`native particle trail lifetime/geometry ${source.render.trailImage}`);
    if (source.render.billboardAlign!==0 && [0,1].some(t=>sampleCurve(source.render.tailLength,t)>0)) this.unresolved.add('native tail geometry for non-INHERIT billboard');
    if (![0, 2].includes(source.render.billboardAlign)) this.unresolved.add(`billboard alignment ${source.render.billboardAlign}`);
    if (source.render.billboardAlign === 2 && source.render.billboardInheritScale) this.unresolved.add('WORLD parent-scale inheritance');
  }
  private word = () => {
    const value=this.random();
    if(!Number.isFinite(value)||value<0||value>=1)throw new Error('Invalid particle random word');
    return Math.min(POLICY.maximumWord,Math.floor(value/PARTICLE_SOURCE.rngUnit));
  };
  private unit = () => f(f(this.word())*PARTICLE_SOURCE.rngUnit);
  private signed() { return f(f(this.unit()*2)-1); }
  private spawn(t: number,origin: Vector3,angle: number) {
    const source=this.source,emitter=source.emitter;
    if(this.particles.length>=Math.min(POLICY.maximumParticles,emitter.maxParticleCount)||!source.movieclip.length)return;
    const signed=this.signed(),life=f(f(sampleCurve(emitter.lifetimeJitter,t))*signed+f(sampleCurve(emitter.lifetime,t)));
    if(!(life>0))return;
    const offset=emitter.spawnPointOffset,position=new Vector3(f(offset.x),f(offset.y),f(offset.z));
    const p={position,previousPosition:position.clone()};let heading=0;
    for(const component of this.components)if(component.__class==='SpawnLocation')nativeSpawnLocation(p,Number(component.spawnShape),scalar(component,'spawnMinSize',t),scalar(component,'spawnMaxSize',t),this.word);
    for(const component of this.components){
      if(component.__class==='SpawnPlanar'){nativeSpawnPlanar(p,{
        minimumAngle:scalar(component,'minAngle',t),maximumAngle:scalar(component,'maxAngle',t),randomAngle:!!component.randomAngle,
        ordinal:this.spawnOrdinal,capacity:emitter.maxParticleCount,
        minimumXY:scalar(component,'minSpeedXY',t),maximumXY:scalar(component,'maxSpeedXY',t),minimumZ:scalar(component,'minSpeedZ',t),maximumZ:scalar(component,'maxSpeedZ',t),
        minimum:scalar(component,'spawnMinSize',t),maximum:scalar(component,'spawnMaxSize',t),
      },this.word);heading=angle;}
      if(component.__class==='SpawnCone')nativeSpawnCone(p,vector(component,'direction',t),scalar(component,'directionJitterAngle',t),scalar(component,'velocity',t),scalar(component,'velocityJitter',t),this.word);
      if(component.__class==='SpawnVelocityComponent')nativeSpawnVelocity(p,vector(component,'velocity',t),vector(component,'velocityJitter',t),this.word);
    }
    p.position.applyAxisAngle(Z,angle);p.previousPosition.applyAxisAngle(Z,angle);
    p.position.set(...p.position.toArray().map(f) as Triple);p.previousPosition.set(...p.previousPosition.toArray().map(f) as Triple);
    if(emitter.followEmitter)for(const point of [p.position,p.previousPosition])point.set(f(point.x+this.frameOrigin.x),f(point.y+this.frameOrigin.y),f(point.z+this.frameOrigin.z));
    const velocity=p.position.clone().sub(p.previousPosition).divideScalar(PARTICLE_SIMULATION.step);
    const rendererWord=()=>{const value=this.rendererRandom();if(!Number.isFinite(value)||value<0||value>=1)throw new Error('Invalid renderer random word');return Math.floor(value/PARTICLE_SOURCE.rngUnit);};
    const jitterUnits=Array.from({length:4},()=>f(f(f(rendererWord())*f(PARTICLE_SOURCE.rngUnit*2))-1)) as [number,number,number,number];
    this.particles.push({id:++this.nextId,age:0,life,...p,velocity,origin:origin.clone(),heading:f(heading),ordinal:this.spawnOrdinal++,rotation:0,jitterUnits,
      clipIndex:rendererWord()%source.movieclip.length,angleJitter:0,spinJitter:0,scaleJitter:0});
  }
  private resetComponents() {
    this.cycleDuration=0;this.infinite=false;
    for(const [index,component] of this.components.entries()){
      if(component.__class==='SpawnRate'){
        const duration=nativeEmitterDuration(Number(component.duration??0),Number(component.durationJitter??0),this.unit);
        this.durations.set(index,duration);
        let state=this.rates.get(index);if(!state){state=new NativeSpawnRate();this.rates.set(index,state);}else state.reset();
        this.cycleDuration=Math.max(this.cycleDuration,duration);this.infinite||=!!component.infinite;
      }
      if(component.__class==='SpawnBurst')this.cycleDuration=Math.max(this.cycleDuration,nativeBurstDuration(this.bursts.get(index)!));
    }
  }
  advance(time: number,origin: Vector3,angle: number,stopped=false) {
    if(!Number.isFinite(time)||time<this.lastTime||![...origin.toArray(),angle].every(Number.isFinite))throw new Error('Emitter time/origin must be finite and monotonic');
    if(this.curls.length&&(this.source.emitter.components!==this.components||JSON.stringify(this.components.filter(component=>component.__class==='CurlNoise'))!==this.curlSignature))throw new Error('Native CurlNoise source changed');
    if(this.source.emitter.followEmitter){
      this.frameOrigin.set(f(origin.x/this.componentScale),f(origin.z/this.componentScale),f(origin.y/(PARTICLE_ALTITUDE_SCALE*this.componentScale)));
      if(!this.frameOrigin.toArray().every(Number.isFinite))throw new Error('Invalid particle world origin');
    }
    const delta=time-this.lastTime;this.lastTime=time;
    this.clock.advance(delta,(_elapsed,dt)=>{
      const elapsed=this.cycleTime,before=f(elapsed-f(this.source.emitter.emitterDelay));
      const phase=nativeEmitterPhase(elapsed,this.source.emitter.emitterDelay,this.cycleDuration,this.infinite,!stopped,this.durationLimit);
      for(let i=this.particles.length-1;i>=0;i--){const p=this.particles[i];p.age=f(p.age+dt);if(p.age>p.life)this.particles.splice(i,1);}
      const capacity=Math.min(POLICY.maximumParticles,this.source.emitter.maxParticleCount);
      if(this.particles.length<capacity&&nativeEmissionAllowed(elapsed,this.source.emitter.emitterDelay,this.durationLimit,!stopped)){
        let count=0;
        for(const [index,component] of this.components.entries()){
          if(component.__class==='SpawnRate'){
            const state=this.rates.get(index)!;
            count=(count+state.advance(before,dt,this.durations.get(index)!,!!component.infinite,scalar(component,'spawnRate',0),scalar(component,'spawnRateJitter',0),this.unit))|0;
            if(state.limited)this.unresolved.add('SpawnRate iteration capacity');
          }
          if(component.__class==='SpawnBurst')count=(count+nativeBurstCount(this.bursts.get(index)!,elapsed,this.source.emitter.emitterDelay,dt))|0;
        }
        count=Math.min(count,capacity-this.particles.length);
        for(let n=0;n<count;n++)this.spawn(phase,origin,angle);
      }
      const gravity=sampleCurve(this.source.emitter.gravity,phase);
      for(const p of this.particles){
        for(const component of this.components)if(component.__class==='Deceleration')nativeDeceleration(p,vector(component,'deceleration',phase));
        if(this.source.emitter.followEmitter){const o=this.source.emitter.spawnPointOffset;nativeFollowPoint(p,this.scratch.set(o.x,o.y,o.z).applyAxisAngle(Z,angle).add(this.frameOrigin));}
        else {
          const curls=this.curls;
          if(!curls.length)nativeVerletStep(p,gravity,this.source.emitter.mass);
          else {
            let force:Triple=[0,0,0];
            for(const component of curls)force=nativeCurlForce(p.position.toArray(),scalar(component,'frequency',phase,1),scalar(component,'strength',phase,40),force);
            nativeVerletForceStep(p,gravity.map(value=>f(f(value)*f(this.source.emitter.mass))),this.source.emitter.mass,force);
          }
        }
        for(const component of this.components)if(component.__class==='Ground'||component.__class==='SimpleGround')nativeGround(p,scalar(component,'bounciness',phase),scalar(component,'friction',phase),component.__class==='SimpleGround');
        p.velocity.copy(p.position).sub(p.previousPosition).divideScalar(dt);
        const fraction=Math.min(1,f(p.age/p.life)),render=this.source.render;
        p.angleJitter=f(p.jitterUnits[1]*f(sampleCurve(render.angleJitter,fraction)));
        p.spinJitter=f(p.jitterUnits[2]*f(sampleCurve(render.rotationSpeedJitter,fraction)));
        p.scaleJitter=f(p.jitterUnits[0]*f(sampleCurve(render.scaleJitter,fraction)));
        p.rotation=f(p.rotation+f(f(f(sampleCurve(render.rotationSpeed,fraction))+p.spinJitter)*dt));
      }
      this.cycleTime=f(elapsed+dt);
      if(this.source.emitter.emitterLoop&&nativeEmitterPhase(this.cycleTime,this.source.emitter.emitterDelay,this.cycleDuration,this.infinite,!stopped,this.durationLimit)>=1){
        this.cycleTime=0;this.spawnOrdinal=0;this.resetComponents();
      }
    });
  }
  get emissionState() { return {time:this.cycleTime,duration:this.cycleDuration,infinite:this.infinite,ordinal:this.spawnOrdinal}; }
  get emissionDuration() {
    if (this.source.emitter.emitterLoop || this.components.some(c => c.__class === 'SpawnRate' && c.infinite)) return Infinity;
    return this.source.emitter.emitterDelay + this.cycleDuration;
  }
}
