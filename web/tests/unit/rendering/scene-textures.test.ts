import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneTextureFrame, sceneTexturePlacement } from '../../../src/render/terrain/scene-textures';
import { CombatTimeline, type CombatGraph } from '../../../src/render/combat/combat-clip';

test('source scene texture projection centers and reflects the original root, with native zero-extent defaults', () => {
  assert.deepEqual(sceneTexturePlacement(64, 128, 32, 64), { x: 32, y: 64, scaleX: 2, scaleY: -2 });
  assert.deepEqual(sceneTexturePlacement(1, 16, 0, 0), { x: .5, y: 8, scaleX: 1, scaleY: -1 });
  assert.throws(() => sceneTexturePlacement(2049, 10, 20, 20), /Invalid/);
  assert.throws(() => sceneTexturePlacement(16.5, 10, 20, 20), /Invalid/);
  assert.throws(() => sceneTexturePlacement(64, 64, -1, 20), /Invalid/);
});

test('source cached texture frames preserve float32 interval boundaries and wrap', () => {
  assert.equal(sceneTextureFrame(0, 4, 2), 0);
  assert.equal(sceneTextureFrame(.499, 4, 2), 0);
  assert.equal(sceneTextureFrame(.5, 4, 2), 1);
  assert.equal(sceneTextureFrame(1.999, 4, 2), 3);
  assert.equal(sceneTextureFrame(2, 4, 2), 0);
  assert.equal(sceneTextureFrame(500, 1, 0), 0);
  assert.throws(() => sceneTextureFrame(1, 4, 0), /Invalid/);
});

test('source mask controls capture their geometry and scope it to the following display objects', () => {
  const graph: CombatGraph = { source: 'fixture', sourceSha256: '', exports: { root: 1 }, textures: [], texts: {}, modifiers: { 10: 38, 11: 39, 12: 40 }, matrices: [[1, 0, 0, 1, 0, 0]], colors: [[255, 255, 255, 255, 0, 0, 0]], shapes: { 2: [], 3: [], 4: [] }, clips: { 1: { children: [10, 2, 11, 3, 12, 4], blending: [0, 0, 0, 0, 0, 0], fps: 30, labels: {}, frames: [[[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0], [5, 0, 0]]] } } };
  assert.throws(() => new CombatTimeline(graph, 1).sample(0, 0), /Unsupported/);
  const parts = new CombatTimeline(graph, 1, 0, Math.random, true).sample(0, 0);
  assert.deepEqual(parts.map(part => part.shape), [3, 4]);
  assert.deepEqual(parts[0].mask?.map(part => part.shape), [2]);
  assert.equal(parts[1].mask, undefined);
  assert.equal(parts[0].mask![0].mask, undefined);
});
