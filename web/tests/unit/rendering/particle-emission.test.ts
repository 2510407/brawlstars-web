import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Vector3} from 'three';
import {EffectParticles} from '../../../src/render/effects/effect-particles';
import {nativeBurstCount,nativeBurstDuration,nativeBurstTable,PARTICLE_EMISSION} from '../../../src/render/effects/particle-emission';
import {PARTICLE_SIMULATION} from '../../../src/render/effects/particle-simulation';
import type {NativeEmitter} from '../../../src/render/effects/effects-source';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/particle-burst/native-fixtures.json',import.meta.url),'utf8'));
const MANIFEST=JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json',import.meta.url),'utf8'));
const POLICY={epsilon:2e-6,wordRange:4294967296} as const;

test('403 original Burst tables match native half-open windows, delays, ignored multiplier and duration',()=>{
  assert.deepEqual(PARTICLE_EMISSION.build,FIXTURE.build);
  assert.equal(FIXTURE.tables.length,403);
  for(const table of FIXTURE.tables){
    const entries=nativeBurstTable(table.bursts);
    for(const row of table.results){
      assert.equal(nativeBurstCount(entries,row.elapsed,row.delay),row.count,`${table.name}:${row.elapsed}:${row.delay}`);
      assert.equal(nativeBurstDuration(entries),row.duration,table.name);
    }
  }
  for(const entries of [[{t:NaN,c:1}],[{t:0,c:-1}],[{t:0,c:.5}],[{t:0,c:Infinity}]])assert.throws(()=>nativeBurstTable(entries),/Invalid native Burst/);
});

test('four original looping emitters and six controller cases preserve native counts, random consumption, live particles and cycle ordinals',()=>{
  for(const c of FIXTURE.lifecycles){
    const source=structuredClone(MANIFEST.emitters[c.name]??MANIFEST.emitters.nita_def_groundcrack) as NativeEmitter;
    source.emitter=structuredClone(c.emitter);
    Object.assign(source.render,{rotationSpeed:0,rotationSpeedJitter:0,angleJitter:0,scaleJitter:0,trailEnabled:false,orientToDirection:false,tailLength:0,tailLengthJitter:0});
    source.movieclip=[source.movieclip[0]];
    let simulationUsed=0,rendererUsed=0;
    const simulationRandom=()=>{assert.ok(simulationUsed<c.randomWords.simulation.length,`${c.name}: excess simulation RNG`);return c.randomWords.simulation[simulationUsed++]/POLICY.wordRange;};
    const rendererRandom=()=>{assert.ok(rendererUsed<c.randomWords.renderer.length,`${c.name}: excess renderer RNG`);return c.randomWords.renderer[rendererUsed++]/POLICY.wordRange;};
    const simulation=new EffectParticles(source,simulationRandom,rendererRandom,c.limit??PARTICLE_EMISSION.defaultDurationLimit);
    assert.equal(simulation.emissionState.duration,c.initialDuration,c.name);
    for(const [index,row] of c.results.entries()){
      const label=`${c.name}:frame${index}`;
      simulation.advance((index+1)*PARTICLE_SIMULATION.step,new Vector3(),0,!row.enabled);
      assert.deepEqual(simulation.emissionState,{time:row.time,duration:row.duration,infinite:row.infinite,ordinal:row.ordinal},label);
      assert.equal(simulation.particles.length,row.particles.length,`${label}:count`);
      for(const [i,expected] of row.particles.entries()){
        const actual=simulation.particles[i];
        for(const key of ['id','ordinal','age','life','rotation'] as const)assert.equal(actual[key],expected[key],`${label}:${key}`);
        for(const [key,want] of [['position',expected.position],['previousPosition',expected.previous]] as const){
          actual[key].toArray().forEach((v,j)=>assert.ok(Math.abs(v-want[j])<POLICY.epsilon,`${label}:${key}${j}:${v} != ${want[j]}`));
        }
      }
    }
    assert.equal(simulationUsed,c.randomWords.simulation.length,`${c.name}: simulation RNG total`);
    assert.equal(rendererUsed,c.randomWords.renderer.length,`${c.name}: renderer RNG total`);
    const before=simulation.emissionState;simulation.advance(c.frames*PARTICLE_SIMULATION.step,new Vector3(),0,true);
    assert.deepEqual(simulation.emissionState,before,`${c.name}: paused clock`);
    assert.deepEqual([...simulation.unresolved],[]);
  }
});
