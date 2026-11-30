import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { applyCombatCamera } from '../../../src/render/combat/combat-camera';
import { createParticleContext, nativeParticleMotionAngle, PARTICLE_ALTITUDE_SCALE, PARTICLE_INHERIT, setInheritedParticleMatrix } from '../../../src/render/effects/particle-inherit';

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../research/native/particle-inherit/native-fixtures.json', import.meta.url), 'utf8'));
const POLICY = { epsilon: 2e-6, basisEpsilon: 8e-6, origin: [10, 1, 21] } as const;
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual-expected)<POLICY.epsilon, `${actual} != ${expected}`);
const nativeProject = (p: number[], m: number[]) => {
  const v = [p[0],p[1],p[2],1], clip = Array.from({length:4}, (_, row) => v.reduce((sum, value, col) => sum+value*m[4*col+row], 0));
  return clip.slice(0,3).map(value => value/clip[3]);
};

test('INHERIT contexts and 108 stretched SC transforms match original ARM64 blocks on 432 source points', () => {
  assert.deepEqual(PARTICLE_INHERIT.build,FIXTURE.build);
  assert.equal(PARTICLE_ALTITUDE_SCALE,.6);
  assert.equal(FIXTURE.cases.length,108);
  for (const row of FIXTURE.cases) {
    const c=row.camera, camera=new PerspectiveCamera(), root=new Object3D();
    applyCombatCamera(camera,c.width,c.height,{x:c.focus[0],y:c.focus[1]},new Vector3(),c.zoom);
    const context=createParticleContext(camera,row.flipped), selected=row.ground?context.ground:context.normal;
    selected.forEach((col,i) => col.forEach((value,j) => assert.ok(Math.abs(value-row.basis[i][j])<POLICY.basisEpsilon)));
    root.position.fromArray(POLICY.origin);
    setInheritedParticleMatrix(root,context,row.degrees,row.scale,row.stretch,row.ground);
    for (const p of row.points) {
      const actual=new Vector3(p.source[0],-p.source[1],0).applyMatrix4(root.matrix).toArray();
      const expected=p.browserDelta.map((value:number,i:number)=>value+POLICY.origin[i]);
      actual.forEach((value,i) => close(value,expected[i]));
      const ndc=nativeProject([expected[0]*300,-expected[2]*300,expected[1]*300],c.projectionView);
      new Vector3(...actual).project(camera).toArray().forEach((value,i) => close(value,ndc[i]));
    }
    root.updateMatrixWorld(true);
    assert.equal(root.matrixAutoUpdate,false);assert.deepEqual(root.matrixWorld.elements,root.matrix.elements);
  }
});

test('normal context follows camera view; floor context holds orientation and invalid snapshots fail explicitly', () => {
  const camera=new PerspectiveCamera();camera.rotation.set(-.8,.25,.1);camera.updateMatrixWorld(true);
  const before=createParticleContext(camera);camera.rotation.set(-.4,-.5,.3);camera.updateMatrixWorld(true);
  const after=createParticleContext(camera);
  assert.notDeepEqual(after.normal,before.normal);assert.deepEqual(after.ground,before.ground);
  const root=new Object3D();assert.throws(()=>setInheritedParticleMatrix(root,after,NaN,1,[1,1],false),/Invalid INHERIT/);
  root.position.x=Infinity;assert.throws(()=>setInheritedParticleMatrix(root,after,0,1,[1,1],false),/Invalid INHERIT/);
  camera.matrixWorldInverse.elements.fill(0);assert.throws(()=>createParticleContext(camera),/Degenerate particle camera/);
  camera.matrixWorldInverse.elements[0]=NaN;assert.throws(()=>createParticleContext(camera),/Invalid particle camera/);
});

test('motion heading agrees with 36 original ARM64 cases, including retained stopped heading and both handedness branches', () => {
  assert.equal(FIXTURE.headingCases.length,36);
  for (const row of FIXTURE.headingCases) {
    const actual=nativeParticleMotionAngle(row.delta[0],row.delta[1],row.cachedBefore,row.baseDegrees,row.positionScale);
    assert.equal(actual.heading,row.heading);assert.equal(actual.degrees,row.degrees);
  }
  assert.throws(()=>nativeParticleMotionAngle(NaN,0,0,0),/Invalid particle motion/);
});
