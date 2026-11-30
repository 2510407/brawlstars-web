import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, InstancedMesh, Mesh, MeshBasicMaterial, type WebGLRenderer } from 'three';
import { applyWorldPass, bindWorldDepthRange } from '../../../src/render/terrain/world-pass';

test('ground and water draws bracket GL depth range without changing authored transforms or unrelated terrain', () => {
  const calls: unknown[] = [];
  const renderer = { getContext: () => ({ depthRange: (near: number, far: number) => calls.push([near, far]) }) } as unknown as WebGLRenderer;
  const ground = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  ground.position.set(2, .006735, 4);
  ground.onBeforeRender = () => { calls.push('before'); };
  ground.onAfterRender = () => { calls.push('after'); };
  const position = ground.position.clone();
  bindWorldDepthRange(ground, 0);
  bindWorldDepthRange(ground, 0);
  assert.equal(ground.renderOrder, -2);
  const draw = (mesh: Mesh) => {
    mesh.onBeforeRender(renderer, null!, null!, mesh.geometry, null!, null!);
    mesh.onAfterRender(renderer, null!, null!, mesh.geometry, null!, null!);
  };
  draw(ground);
  assert.deepEqual(calls, ['before', [.75, 1], 'after', [0, 1]]);
  assert.deepEqual(ground.position, position);
  calls.length = 0;
  const water = new InstancedMesh(ground.geometry, ground.material, 1);
  const owned = applyWorldPass(water, 1);
  assert.equal(water.renderOrder, -1);
  draw(water);
  assert.deepEqual(calls, [[.5, .75], [0, 1]]);
  const wall = new InstancedMesh(ground.geometry, ground.material, 1);
  assert.deepEqual(applyWorldPass(wall, 0), []);
  assert.equal(wall.userData.worldDepthRangeBound, undefined, 'wall/grass layer mapping is not inferred from ground');
  for (const material of owned) material.dispose();
  ground.geometry.dispose();
  (ground.material as MeshBasicMaterial).dispose();
});

test('draw cleanup restores full depth range even if an existing after-render hook fails', () => {
  const ranges: number[][] = [];
  const renderer = { getContext: () => ({ depthRange: (...range: number[]) => ranges.push(range) }) } as unknown as WebGLRenderer;
  const mesh = new Mesh();
  mesh.onAfterRender = () => { throw new Error('existing callback failed'); };
  bindWorldDepthRange(mesh, 1);
  assert.throws(() => mesh.onAfterRender(renderer, null!, null!, mesh.geometry, null!, null!), /existing callback failed/);
  assert.deepEqual(ranges, [[0, 1]]);
  mesh.geometry.dispose();
  (mesh.material as MeshBasicMaterial).dispose();
});
