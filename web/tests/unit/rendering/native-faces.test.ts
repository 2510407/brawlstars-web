import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MeshToonMaterial } from 'three';
import { CombatTimeline, type CombatGraph } from '../../../src/render/combat/combat-clip';
import { faceFrame, prepareFaceGraph, hasNativeStencil, selectFaceAction, type FaceBinding } from '../../../src/render/actors/native-faces';

const GRAPH = JSON.parse(readFileSync(new URL('../../../public/assets/faces/native/actors/shelly.json', import.meta.url), 'utf8')) as CombatGraph;
const BINDINGS: Record<string, FaceBinding> = JSON.parse(readFileSync(new URL('../../../public/assets/faces/native-manifest.json', import.meta.url), 'utf8')).actors.shelly.bindings;

test('equal face weights retain native registration order, including menu states before walk', () => {
  assert.equal(selectFaceAction([{ name: 'win', weight: 0.5 }, { name: 'idle', weight: 0.5 }], BINDINGS), 'idle');
  assert.equal(selectFaceAction([{ name: 'walk', weight: 0.5 }, { name: 'win', weight: 0.5 }], BINDINGS), 'win');
  assert.equal(selectFaceAction([{ name: 'idle', weight: 0.4 }, { name: 'win', weight: 0.6 }], BINDINGS), 'win');
  assert.equal(selectFaceAction([{ name: 'attack', weight: 1 }], BINDINGS), 'idle');
});

test('source stencil constants remain eligible when the default uniform is omitted', () => {
  for (const id of ['nita', 'shelly']) {
    const raw = readFileSync(new URL(`../public/assets/models/${id}.glb`, new URL("../../", import.meta.url)));
    const gltf = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)).toString());
    const material = new MeshToonMaterial(); material.userData = gltf.materials[0].extras;
    assert.equal(hasNativeStencil(material), true, id);
    if (id === 'nita') assert.equal(material.userData.SC_shader.variables.floatVectors, undefined);
    material.dispose();
  }
});

test('single-frame source face roots preserve animated nested blinking', () => {
  const root = GRAPH.exports.shelly_face, clip = GRAPH.clips[root];
  assert.equal(clip.frames.length, 1);
  const nested = clip.children.find(id => (GRAPH.clips[id]?.frames.length ?? 0) > 1)!;
  assert.ok(nested);
  const timeline = new CombatTimeline(prepareFaceGraph(GRAPH), root);
  const samples = new Set<string>();
  for (let frame = 0; frame < GRAPH.clips[nested].frames.length; frame++) {
    const time = frame / GRAPH.clips[nested].fps;
    assert.equal(faceFrame(1, clip.fps, time, -1), 0);
    samples.add(JSON.stringify(timeline.sample(time, 0)));
  }
  assert.ok(samples.size > 1, 'Holding the root must not flatten the nested expression');
});

test('native frozen faces hold a valid source frame and preserve the native out-of-range no-seek rule', () => {
  assert.equal(faceFrame(90, 30, 3.5, -1), 15);
  assert.equal(faceFrame(90, 30, 3.5, 7), 7);
  assert.equal(faceFrame(90, 30, 300, 90), 0);
  for (const args of [[0, 30, 0, -1], [90, 0, 0, -1], [90, 30, -1, -1], [90, 30, NaN, -1], [90, 30, 0, -2]]) assert.throws(() => faceFrame(...args as [number, number, number, number]), /facial clock/);
});

test('empty native face text is a no-op; mask delimiters are supported and unknown modifiers fail', () => {
  const graph: CombatGraph = { ...GRAPH, texts: { 999: { text: '' } } };
  const prepared = prepareFaceGraph(graph);
  assert.deepEqual(prepared.clips[999].frames, [[]]);
  assert.deepEqual(prepared.texts, {});
  assert.equal(graph.clips[999], undefined);
  assert.throws(() => prepareFaceGraph({ ...GRAPH, texts: { 999: { text: 'missing font' } } }), /facial text/);
  assert.deepEqual(prepareFaceGraph({ ...GRAPH, modifiers: { 999: 38, 1000: 39, 1001: 40 } }).modifiers, { 999: 38, 1000: 39, 1001: 40 });
  assert.throws(() => prepareFaceGraph({ ...GRAPH, modifiers: { 999: 41 } }), /facial mask modifier/);
});
