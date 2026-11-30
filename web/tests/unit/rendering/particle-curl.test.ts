import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {nativeNoiseGradient,nativeCurlForce} from '../../../src/render/effects/particle-curl';
import {Vector3} from 'three';
import {nativeVerletForceStep} from '../../../src/render/effects/particle-simulation';
import {EffectParticles} from '../../../src/render/effects/effect-particles';
import type {NativeEmitter} from '../../../src/render/effects/effects-source';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/effect-dynamics/native-fixtures.json',import.meta.url),'utf8'));
const POLICY={gradientTolerance:0.00001,forceTolerance:0.001};
test('384 source noise derivatives match unchanged original ARM64 across three seeds and signed cells',()=>{
  for(const row of FIXTURE.noise){const actual=nativeNoiseGradient(row.point,row.seed);for(let i=0;i<3;i++)assert.ok(Math.abs(actual[i]-row.gradient[i])<=POLICY.gradientTolerance,JSON.stringify({row,actual}));}
  for(const point of [[NaN,0,0],[Infinity,0,0],[2**31,0,0],[-(2**31)-256,0,0]])assert.throws(()=>nativeNoiseGradient(point),/Invalid native noise/);
  assert.throws(()=>nativeCurlForce([0,0,0],1,1,[1e300,0,0]),/outside the float range/);
});
test('228 source CurlNoise force samples match original normalization and additive force semantics',()=>{
  for(const row of FIXTURE.curl){const actual=nativeCurlForce(row.point,row.frequency,row.strength,row.initial);for(let i=0;i<3;i++)assert.ok(Math.abs(actual[i]-row.force[i])<=POLICY.forceTolerance,JSON.stringify({row,actual}));}
});

test('96 original force/integration frames preserve additive gravity, mass division and previous positions',()=>{
  for(const row of FIXTURE.integration){
    const p={position:new Vector3(...row.position.map(Math.fround)),previousPosition:new Vector3(...row.previous.map(Math.fround))};
    for(const sample of row.steps){
      const initial=row.gravity.map((n:number)=>Math.fround(Math.fround(n)*Math.fround(row.mass)));
      const force=nativeCurlForce(p.position.toArray(),row.frequency,row.strength);force.forEach((n,i)=>assert.ok(Math.abs(n-sample.componentForce[i])<POLICY.forceTolerance,JSON.stringify({mass:row.mass,gravity:row.gravity,position:p.position.toArray(),force,sample})));
      nativeVerletForceStep(p,initial,row.mass,force);p.position.toArray().forEach((n,i)=>assert.ok(Math.abs(n-sample.position[i])<POLICY.gradientTolerance));p.previousPosition.toArray().forEach((n,i)=>assert.ok(Math.abs(n-sample.previous[i])<POLICY.gradientTolerance));
    }
  }
});

test('both supplied confetti sources apply CurlNoise without extra RNG words or changed birth counts',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json',import.meta.url),'utf8'));
  for(const name of ['draco_def_ulti_use_confetti','draco_def_ulti_use_confetti_red']){
    const source=manifest.emitters[name] as NativeEmitter,without=structuredClone(source);without.emitter.components=without.emitter.components!.filter(c=>c.__class!=='CurlNoise');let a=0,b=0;
    const actual=new EffectParticles(source,()=>{a++;return .5;}),control=new EffectParticles(without,()=>{b++;return .5;});
    for(let i=1;i<=10;i++){actual.advance(i*.05,new Vector3(1,2,3),0);control.advance(i*.05,new Vector3(1,2,3),0);}
    assert.equal(a,b);assert.equal(actual.particles.length,control.particles.length);assert.ok(actual.particles.length>0);
    assert.ok(actual.particles.some((p,i)=>p.position.distanceTo(control.particles[i].position)>.0001));assert.deepEqual([...actual.unresolved],[]);
    const bad=structuredClone(source);delete bad.emitter.components!.find(c=>c.__class==='CurlNoise')!.frequency;assert.throws(()=>new EffectParticles(bad),/Unresolved native CurlNoise/);
    const changed=structuredClone(source),guarded=new EffectParticles(changed,()=>.5);guarded.advance(.05,new Vector3(),0);const before=guarded.particles.map(p=>p.position.toArray());changed.emitter.components!.find(c=>c.__class==='CurlNoise')!.frequency=6;
    assert.throws(()=>guarded.advance(.1,new Vector3(),0),/source changed/);assert.deepEqual(guarded.particles.map(p=>p.position.toArray()),before);
  }
});
