import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Vector3} from 'three';
import {NativeParticleClock,nativeDeceleration,nativeFollowPoint,nativeGround,nativeSpawnCone,nativeSpawnLocation,nativeSpawnPlanar,nativeSpawnVelocity,nativeVerletStep,PARTICLE_SIMULATION} from '../../../src/render/effects/particle-simulation';
import {EffectParticles} from '../../../src/render/effects/effect-particles';
import type {NativeEmitter} from '../../../src/render/effects/effects-source';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/particle-simulation/native-fixtures.json',import.meta.url),'utf8'));
const POLICY={epsilon:2e-6} as const;
const close=(actual:number,expected:number,label:string)=>assert.ok(Math.abs(actual-expected)<POLICY.epsilon,`${label}: ${actual} != ${expected}`);
const state=(p:number[],previous:number[])=>({position:new Vector3(...p),previousPosition:new Vector3(...previous)});

test('native particle clock matches 137 original ARM64 frames, positive debt and the two-second frame cap',()=>{
  assert.deepEqual(PARTICLE_SIMULATION.build,FIXTURE.build);
  for(const c of FIXTURE.clocks){const clock=new NativeParticleClock();for(const row of c.results){let steps=0;clock.advance(row.delta,()=>steps++);assert.equal(steps,row.steps);assert.equal(clock.debt,row.debt);assert.equal(clock.elapsed,row.elapsed);}}
  assert.throws(()=>new NativeParticleClock().advance(NaN,()=>{}),/Invalid particle frame/);
});

test('shared simulator matches forty full original ARM64 lifecycle updates, newborn movement, aging/removal and independent renderer random consumption',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json',import.meta.url),'utf8'));
  for(const c of FIXTURE.lifecycles){
    const source=structuredClone(manifest.emitters.nita_def_groundcrack) as NativeEmitter;
    Object.assign(source.emitter,{maxParticleCount:4,emitterDelay:0,emitterLoop:false,followEmitter:false,lifetime:Math.fround(.09),lifetimeJitter:0,mass:1,gravity:[0,0,-9.8],spawnPointOffset:{x:.2,y:.3,z:.08}});
    source.emitter.components=[{__class:'SpawnRate',duration:Math.fround(.061),durationJitter:0,infinite:false,spawnRate:60,spawnRateJitter:0},
      {__class:'SpawnPlanar',minAngle:0,maxAngle:60,minSpeedXY:.2,maxSpeedXY:1.3,minSpeedZ:.1,maxSpeedZ:2,spawnMinSize:0,spawnMaxSize:.1,randomAngle:true}];
    if(c.withConstraints)source.emitter.components.push({__class:'Deceleration',deceleration:[.3,.6,.4]},{__class:'Ground',bounciness:.65,friction:.25});
    Object.assign(source.render,{rotationSpeed:10,rotationSpeedJitter:4,angleJitter:0,scaleJitter:0,trailEnabled:false});
    source.movieclip=Array.from({length:4},()=>source.movieclip[0]);
    let simulationUsed=0,rendererUsed=0;
    const simulationRandom=()=>{assert.ok(simulationUsed<c.randomWords.simulation.length);return c.randomWords.simulation[simulationUsed++]/4294967296;};
    const rendererRandom=()=>{assert.ok(rendererUsed<c.randomWords.renderer.length);return c.randomWords.renderer[rendererUsed++]/4294967296;};
    const simulation=new EffectParticles(source,simulationRandom,rendererRandom);
    for(const [index,row] of c.results.entries()){
      simulation.advance((index+1)*PARTICLE_SIMULATION.step,new Vector3(),0);
      assert.equal(simulation.particles.length,row.particles.length,`frame${index}: count`);
      for(const [i,expected] of row.particles.entries()){
        const actual=simulation.particles[i];assert.equal(actual.id,expected.ordinal+1);assert.equal(actual.age,expected.age);assert.equal(actual.life,expected.life);
        actual.position.toArray().forEach((v,j)=>close(v,expected.position[j],`frame${index}:position${j}`));
        actual.previousPosition.toArray().forEach((v,j)=>close(v,expected.previous[j],`frame${index}:previous${j}`));
        close(actual.heading,expected.heading,'heading');close(actual.rotation,expected.rotation,'rotation');
        assert.deepEqual(actual.jitterUnits,expected.jitterUnits);assert.equal(actual.clipIndex,expected.selector%4);
      }
    }
    assert.equal(simulationUsed,c.randomWords.simulation.length);assert.equal(rendererUsed,c.randomWords.renderer.length);
    assert.deepEqual([...simulation.unresolved],[]);
  }
});

test('Verlet, mass/force, deceleration, follow point and both ground constraints match 378 original ARM64 steps',()=>{
  for(const c of FIXTURE.integration){
    const p=state(c.position.map(Math.fround),c.previous.map(Math.fround));
    for(const [index,row] of c.results.entries()){
      if(c.deceleration)nativeDeceleration(p,c.deceleration);
      if(c.follow)nativeFollowPoint(p,new Vector3(...c.point));else nativeVerletStep(p,c.gravity,c.mass);
      if(c.constraint)nativeGround(p,c.bounciness,c.friction,c.constraint==='simpleGround');
      p.position.toArray().forEach((v,i)=>close(v,row.position[i],`${c.constraint??'free'}:${index}:position${i}`));
      p.previousPosition.toArray().forEach((v,i)=>close(v,row.previous[i],`${c.constraint??'free'}:${index}:previous${i}`));
    }
  }
  assert.throws(()=>nativeVerletStep(state([0,0,0],[0,0,0]),[0,0,0],0),/Invalid native Verlet/);
});

test('72 source spawn cases match ARM64 positions and RNG consumption for point/circle/sphere, planar, cone and velocity',()=>{
  assert.equal(FIXTURE.spawns.length,72);
  for(const c of FIXTURE.spawns){
    const p=state([1,2,3],[1,2,3]);let used=0;
    const word=()=>{assert.ok(used<c.randomWords.length,`${c.kind}: excess random read`);return c.randomWords[used++];};
    if(c.kind==='location')nativeSpawnLocation(p,c.shape,c.minimum,c.maximum,word);
    if(c.kind==='planar')assert.equal(nativeSpawnPlanar(p,c,word),c.heading);
    if(c.kind==='velocity')nativeSpawnVelocity(p,c.velocity,c.jitter,word);
    if(c.kind==='cone')nativeSpawnCone(p,c.direction,c.angle,c.velocity,c.jitter,word);
    assert.equal(used,c.randomWords.length,c.kind);
    p.position.toArray().forEach((v,i)=>close(v,c.result.position[i],`${c.kind}:position${i}`));
    p.previousPosition.toArray().forEach((v,i)=>close(v,c.result.previous[i],`${c.kind}:previous${i}`));
  }
});
