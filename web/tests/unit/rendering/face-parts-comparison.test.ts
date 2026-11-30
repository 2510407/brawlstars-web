import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { ClipPart, CombatGraph } from '../../../src/render/combat/combat-clip';
import { CombatTimeline } from '../../../src/render/combat/combat-clip';
import { faceFrame, prepareFaceGraph, type FaceActorData } from '../../../src/render/actors/native-faces';
import { sameClipParts } from '../../../src/render/actors/face-parts-comparison';

const sourceGraph = JSON.parse(readFileSync(new URL('../../../public/assets/faces/native/actors/shelly.json', import.meta.url), 'utf8')) as CombatGraph;
const graph = prepareFaceGraph(sourceGraph);
const actor = JSON.parse(readFileSync(new URL('../../../public/assets/faces/native-manifest.json', import.meta.url), 'utf8')).actors.shelly as FaceActorData;

test('Shelly native graph exports stay equivalent to JSON comparison across face ticks', () => {
  const tickRate = Math.max(...Object.values(graph.clips).map(clip => clip.fps));
  assert.ok(tickRate > 0);
  const exports = [...new Set(Object.values(actor.bindings).map(binding => binding.export))];
  assert.ok(exports.length > 1, 'fixture covers multiple face exports');
  let sawConsecutiveIdentical = false;
  let sawAnimatedChange = false;

  for (const exportName of exports) {
    const root = graph.exports[exportName];
    assert.notEqual(root, undefined, `Shelly export ${exportName} exists in the graph`);
    const rootClip = graph.clips[root];
    assert.ok(rootClip, `Shelly export ${exportName} is a clip`);
    const timeline = new CombatTimeline(graph, root);
    let previous: ClipPart[] | undefined;
    let previousJson: string | undefined;
    let firstParts: ClipPart[] | undefined;
    let firstJson: string | undefined;
    let blinkParts: ClipPart[] | undefined;
    let blinkJson: string | undefined;

    for (let tick = 0; tick <= Math.ceil(4 * tickRate); tick++) {
      const time = tick / tickRate;
      const frame = faceFrame(rootClip.frames.length, rootClip.fps, time, -1);
      const parts = timeline.sample(time, frame);
      const json = JSON.stringify(parts);
      if (firstJson === undefined) { firstJson = json; firstParts = parts; }
      if (Math.abs(time - 3.7) < 1 / tickRate) { blinkParts = parts; blinkJson = json; }
      if (previous) {
        const jsonEqual = json === previousJson;
        assert.equal(sameClipParts(previous, parts), jsonEqual, `${exportName} tick ${tick} matches the JSON oracle`);
        sawConsecutiveIdentical ||= jsonEqual;
        sawAnimatedChange ||= !jsonEqual;
      }
      previous = parts;
      previousJson = json;
    }
    if (exportName === actor.bindings.idle.export) {
      assert.ok(firstParts && blinkParts && firstJson !== undefined && blinkJson !== undefined);
      assert.notEqual(blinkJson, firstJson, 'Shelly idle sample around 3.7 s includes its blink/eye animation');
      assert.equal(sameClipParts(firstParts, blinkParts), firstJson === blinkJson, 'blink transition matches the JSON oracle');
    }
    assert.equal(JSON.stringify(firstParts), firstJson, 'later sampling does not mutate the retained first sample');
  }
  assert.ok(sawConsecutiveIdentical, 'real Shelly ticks include adjacent identical samples');
  assert.ok(sawAnimatedChange, 'real Shelly ticks include changes');
});

test('ClipPart numeric comparison follows JSON treatment of signed zero and non-finite values', () => {
  const part = (matrix: ClipPart['matrix'], color: ClipPart['color']): ClipPart => ({ path: 'root/0', shape: 7, matrix, color, blend: 0 });
  const ordinary = part([1, 0, 0, 1, -0, 0], [255, 255, 255, 255, 0, 0, 0]);
  const signedZero = part([1, -0, 0, 1, 0, -0], [255, 255, 255, 255, -0, 0, -0]);
  assert.equal(sameClipParts([ordinary], [signedZero]), JSON.stringify([ordinary]) === JSON.stringify([signedZero]));

  const nonFinite = part([NaN, Infinity, -Infinity, 1, 0, 0], [255, 255, 255, 255, 0, 0, 0]);
  const otherNonFinite = part([Infinity, -Infinity, NaN, 1, 0, 0], [255, 255, 255, 255, 0, 0, 0]);
  assert.equal(sameClipParts([nonFinite], [otherNonFinite]), JSON.stringify([nonFinite]) === JSON.stringify([otherNonFinite]));
  assert.equal(sameClipParts([ordinary], [nonFinite]), JSON.stringify([ordinary]) === JSON.stringify([nonFinite]));
});

test('ClipPart masks, when present, participate in exact recursive comparison', () => {
  const maskPart: ClipPart = { path: 'mask', shape: 4, matrix: [1, 0, 0, 1, 2, 3], color: [255, 255, 255, 255, 0, 0, 0], blend: 0 };
  const content: ClipPart = { path: 'content', shape: 9, matrix: [1, 0, 0, 1, 0, 0], color: [255, 255, 255, 255, 0, 0, 0], blend: 3, mask: [maskPart] };
  const same: ClipPart = { ...content, mask: [{ ...maskPart, matrix: [...maskPart.matrix] }] };
  const different: ClipPart = { ...content, mask: [{ ...maskPart, shape: 5 }] };
  assert.equal(sameClipParts([content], [same]), JSON.stringify([content]) === JSON.stringify([same]));
  assert.equal(sameClipParts([content], [different]), JSON.stringify([content]) === JSON.stringify([different]));
});

test('canonical field changes, part order and part count follow the JSON oracle', () => {
  const base: ClipPart = { path: 'root/0', shape: 3, matrix: [1, 0, 0, 1, 0, 0], color: [255, 255, 255, 255, 0, 0, 0], blend: 0 };
  const changed: ClipPart[] = [{ ...base, path: 'root/1' }, { ...base, shape: 4 }, { ...base, blend: 8 }];
  for (let i = 0; i < 6; i++) { const matrix = [...base.matrix] as ClipPart['matrix']; matrix[i] += .125; changed.push({ ...base, matrix }); }
  for (let i = 0; i < 7; i++) { const color = [...base.color] as ClipPart['color']; color[i] += .25; changed.push({ ...base, color }); }
  for (const part of changed) assert.equal(sameClipParts([base], [part]), JSON.stringify([base]) === JSON.stringify([part]));
  assert.equal(sameClipParts([base], []), false);
  assert.equal(sameClipParts([base, changed[0]], [changed[0], base]), false);
});
