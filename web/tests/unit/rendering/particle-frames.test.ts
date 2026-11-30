import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Vector3} from 'three';
import {EffectParticles} from '../../../src/render/effects/effect-particles';
import {nativeParticleRibbonState, type NativeEmitter} from '../../../src/render/effects/effects-source';
import {nativeParticleMotionAngle,PARTICLE_ALTITUDE_SCALE} from '../../../src/render/effects/particle-inherit';
import {PARTICLE_SIMULATION} from '../../../src/render/effects/particle-simulation';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/particle-ribbon/native-fixtures.json',import.meta.url),'utf8'));
const MANIFEST=JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json',import.meta.url),'utf8'));
const POLICY={epsilon:2e-6};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<POLICY.epsilon,`${a} != ${b}`);

test('six moving-origin controllers match120 original ARM64 steps, world positions, retained displacement and heading',()=>{
  assert.equal(FIXTURE.lifecycles.length,6);
  for(const row of FIXTURE.lifecycles){
    const source=structuredClone(MANIFEST.emitters[row.name]) as NativeEmitter;source.emitter=row.emitter;
    let a=0,b=0;const simulation=new EffectParticles(source,()=>row.randomWords.simulation[a++]/4294967296,()=>row.randomWords.renderer[b++]/4294967296);
    for(const [index,native] of row.results.entries()){
      const origin=row.path[index];simulation.advance((index+1)*PARTICLE_SIMULATION.step,new Vector3(origin[0],origin[2]*PARTICLE_ALTITUDE_SCALE,origin[1]),0,!native.enabled);
      assert.equal(simulation.particles.length,native.particles.length,`${row.name}:${index}`);
      for(const [i,p] of simulation.particles.entries()){
        const expected=native.particles[i];assert.equal(p.age,expected.age);assert.equal(p.life,expected.life);
        p.position.toArray().forEach((v,j)=>close(v,expected.position[j]));
        p.previousPosition.toArray().forEach((v,j)=>close(v,expected.previous[j]));
        const motion=nativeParticleMotionAngle(p.position.x-p.previousPosition.x,p.position.y-p.previousPosition.y,p.heading,0);
        p.heading=motion.heading;assert.deepEqual(motion,{heading:expected.motion.heading,degrees:expected.motion.degrees});
      }
    }
    assert.equal(a,row.randomWords.simulation.length);assert.equal(b,row.randomWords.renderer.length);
    assert.ok(![...simulation.unresolved].some(v=>v.includes('moving-origin')||v.includes('trail lifetime')));
  }
});

test('following particle origin is converted once at nonunit component scale; free particles keep their birth origin',()=>{
  const source=structuredClone(MANIFEST.emitters.meeple_def_atk_projectile_head_glow) as NativeEmitter;
  const scale=Math.fround(.9),simulation=new EffectParticles(source,()=>.5,()=>.5,undefined,scale);
  simulation.advance(.01,new Vector3(10,1,20),0);
  const p=simulation.particles[0];close(p.position.x*scale,10);close(p.position.y*scale,20);close(p.position.z*scale*.6,1);
  simulation.advance(.03,new Vector3(11,1.2,21),0);
  close(p.position.x*scale,11);close(p.position.y*scale,21);close(p.position.z*scale*.6,1.2);
  assert.ok(p.position.distanceToSquared(p.previousPosition)>0);
  const previous=p.previousPosition.clone();simulation.advance(.05,new Vector3(11,1.2,21),0);assert.deepEqual(p.previousPosition,previous);
  const paused=p.position.clone();simulation.advance(.05,new Vector3(12,1.3,22),0);assert.deepEqual(p.position,paused);
  const freeSource=structuredClone(source);freeSource.emitter.followEmitter=false;const free=new EffectParticles(freeSource,()=>.5);free.advance(.01,new Vector3(10,1,20),0);free.advance(.03,new Vector3(11,1.2,21),0);
  assert.deepEqual(free.particles[0].origin.toArray(),[10,1,20]);assert.deepEqual(free.particles[0].position.toArray(),[0,0,0]);
  assert.throws(()=>simulation.advance(.06,new Vector3(1e300,0,0),0),/Invalid particle world origin/);
  assert.throws(()=>new EffectParticles(source,()=>.5,()=>.5,undefined,0),/Invalid particle component scale/);
});

test('all2092 supplied definitions distinguish the679 empty ribbon flags from an actual resource; unknown resources stay unresolved',()=>{
  let empty=0,disabled=0;
  for(const source of Object.values(MANIFEST.emitters) as NativeEmitter[]){
    const state=nativeParticleRibbonState(source.render);if(state==='empty')empty++;else if(state==='disabled')disabled++;else assert.fail('Unexpected current resource');
  }
  assert.equal(empty,679);assert.equal(empty+disabled,2092);
  assert.deepEqual(FIXTURE.ribbonSelections.map((r:{ribbonDrawSelected:boolean})=>r.ribbonDrawSelected),[false,false]);
  const source=structuredClone(MANIFEST.emitters.meeple_def_atk_projectile_head_glow) as NativeEmitter;source.render.trailEnabled=true;
  source.render.trailReference='unresolved test reference';assert.equal(nativeParticleRibbonState(source.render),'unresolved');
  assert.ok([...new EffectParticles(source,()=>.5).unresolved].some(v=>v.includes('trail lifetime/geometry')));
  delete source.render.trailReference;source.render.trailImage='unresolved test image';assert.equal(nativeParticleRibbonState(source.render),'unresolved');
  source.render.trailImage=null as unknown as string;assert.throws(()=>new EffectParticles(source,()=>.5),/Invalid native particle ribbon image/);
});

test('following particles collide with the world floor, including a parent origin below it, against six native integration/constraint steps',()=>{
  for(const row of FIXTURE.worldGroundCases){
    const source=structuredClone(MANIFEST.emitters.meeple_def_atk_projectile_head_glow) as NativeEmitter;
    source.emitter.components!.push({__class:'Ground',bounciness:row.bounciness,friction:row.friction});
    const simulation=new EffectParticles(source,()=>.5),origin=new Vector3(row.point[0],row.point[2]*.6,row.point[1]);
    for(const [i,native] of row.results.entries()){
      simulation.advance((i+1)*PARTICLE_SIMULATION.step,origin,0);
      const p=simulation.particles[0];p.position.toArray().forEach((v,j)=>close(v,native.position[j]));p.previousPosition.toArray().forEach((v,j)=>close(v,native.previous[j]));
    }
  }
});
