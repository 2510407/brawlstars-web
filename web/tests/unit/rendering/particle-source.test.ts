import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { applyCombatCamera } from '../../../src/render/combat/combat-camera';
import { NativeSpawnRate, nativeEmitterDuration, PARTICLE_SOURCE, setWorldParticleMatrix } from '../../../src/render/effects/particle-source';
import { EffectParticles } from '../../../src/render/effects/effect-particles';
import { sampleCurve, type EffectManifest } from '../../../src/render/effects/effects-source';

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../research/native/particle-billboards/native-fixtures.json', import.meta.url), 'utf8'));
const FX = JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json', import.meta.url), 'utf8')) as EffectManifest;
const POLICY = { epsilon: 2e-6 } as const;
const close = (a: number, b: number) => assert.ok(Math.abs(a-b) < POLICY.epsilon, `${a} != ${b}`);

test('source SpawnRate matches 147 original ARM64 updates including the first interval, delay, curve origin and jitter', () => {
  assert.deepEqual(PARTICLE_SOURCE.build, FIXTURE.build); assert.deepEqual(PARTICLE_SOURCE.build, FX.build);
  for (const c of FIXTURE.rateCases) {
    const duration = nativeEmitterDuration(c.duration, c.durationJitter ?? 0, () => c.resetRandomWords[0] * PARTICLE_SOURCE.rngUnit);
    assert.equal(duration, c.resolvedDuration, c.name);
    const rate = new NativeSpawnRate();
    for (const s of c.results) {
      let used = 0;
      const count = rate.advance(s.elapsed, s.dt, duration, c.infinite, c.rate, c.jitter ?? 0,
        () => { assert.ok(used < s.randomWords.length, `${c.name}: excess RNG read`); return s.randomWords[used++] * PARTICLE_SOURCE.rngUnit; }, c.multiplier ?? 1);
      assert.equal(count, s.count, c.name); assert.equal(used, s.randomWords.length, c.name);
      assert.equal(rate.accumulator, s.accumulator, `${c.name}: time debt`);
      assert.equal(rate.jitterOffset, s.jitterOffset, `${c.name}: period jitter`);
      assert.equal(rate.limited, false);
    }
  }
});

test('WORLD particle SC matrices preserve original basis, angle sign and stretch order against native instruction fixtures', () => {
  const basis = FIXTURE.basisCases.find((b: any) => b.mode === 2 && !b.inheritScale).columns as number[][];
  assert.deepEqual(PARTICLE_SOURCE.worldColumns, basis);
  const root = new Object3D(); root.position.set(3, .1, 7);
  for (const c of FIXTURE.clipCases) {
    setWorldParticleMatrix(root, c.degrees, 1, c.stretch);
    const [a,b,z,d] = c.matrix;
    for (const p of [[1,0], [0,1], [3,-2], [-4,7]]) {
      const x=a*p[0]+z*p[1], y=b*p[0]+d*p[1];
      const units=PARTICLE_SOURCE.worldUnits;
      const expected=[(basis[0][0]*x+basis[1][0]*y)/units+3, (basis[0][2]*x+basis[1][2]*y)/units+.1, (-basis[0][1]*x-basis[1][1]*y)/units+7];
      const actual=new Vector3(p[0],-p[1],0).applyMatrix4(root.matrix).toArray();
      actual.forEach((v,i) => close(v,expected[i]));
    }
    assert.equal(root.matrixAutoUpdate,false); root.updateMatrixWorld(true);
    assert.deepEqual(root.matrixWorld.elements,root.matrix.elements);
  }
});

test('WORLD geometry uses native world units and camera basis on 96 independently composed native projection points', () => {
  assert.equal(PARTICLE_SOURCE.worldUnits,300);
  for (const row of FIXTURE.worldProjectionCases) {
    const camera=new PerspectiveCamera(),root=new Object3D(),c=row.camera;
    applyCombatCamera(camera,c.width,c.height,{x:c.focus[0],y:c.focus[1]},new Vector3(),c.zoom);
    root.position.fromArray(row.origin);
    for (const p of row.points) {
      setWorldParticleMatrix(root,p.degrees,row.scale,[1,1]);
      const actual=new Vector3(p.source[0],-p.source[1],0).applyMatrix4(root.matrix).project(camera).toArray();
      actual.forEach((v,i)=>close(v,p.ndc[i]));
    }
  }
});

test('all six current WORLD emitters produce finite source particles and Nita crack is emitted once then drains', () => {
  const names=Object.entries(FX.emitters).filter(([,e])=>e.render.billboardAlign===2).map(([name])=>name);
  assert.equal(names.length,6);
  for (const name of names) {
    const source=FX.emitters[name], e=new EffectParticles(source,()=>.5);
    e.advance(source.emitter.emitterDelay+.05,new Vector3(),0);
    assert.ok(e.particles.length>0,name);
    assert.deepEqual([...e.unresolved],[],name);
    for (const p of e.particles) {
      const root=new Object3D(); setWorldParticleMatrix(root,sampleCurve(source.render.angle,0)+p.angleJitter,1,source.render.stretch);
      assert.ok(root.matrix.elements.every(Number.isFinite),name);
    }
  }
  const crack=new EffectParticles(FX.emitters.nita_def_groundcrack,()=>.5);
  crack.advance(.0001,new Vector3(),0); assert.equal(crack.particles.length,1);
  const id=crack.particles[0].id;
  crack.advance(.5,new Vector3(),0); assert.equal(crack.particles.length,1); assert.equal(crack.particles[0].id,id);
  const paused=JSON.stringify(crack.particles); crack.advance(.5,new Vector3(),0); assert.equal(JSON.stringify(crack.particles),paused);
  crack.advance(2,new Vector3(),0,true); assert.equal(crack.particles.length,0);
});

test('native rate capacity and invalid transform input fail explicitly instead of looping or placing NaNs', () => {
  const rate=new NativeSpawnRate(); rate.advance(0,1,1,false,1e9,0,()=>.5); assert.equal(rate.limited,true);
  rate.reset(); assert.equal(rate.accumulator,0); assert.equal(rate.limited,false);
  assert.throws(()=>rate.advance(0,.1,1,false,-1,0,()=>.5),/Invalid native SpawnRate/);
  assert.throws(()=>setWorldParticleMatrix(new Object3D(),NaN,1,[1,1]),/Invalid WORLD/);
});
