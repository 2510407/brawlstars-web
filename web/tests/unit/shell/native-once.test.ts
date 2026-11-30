import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileNativeLoop, nativeMotionFrame, nativeVisibilityTrack } from '../../../src/ui/core/native-motion';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/vault_information/ui.json', import.meta.url), 'utf8')) as NativeData;
const root = 'vault_pass_info_screen_center';

test('Vault one-shot retains all 200 authored source frames independently from the loop cache', () => {
  const id = graph.exports[root], clip = graph.clips[id];
  const once = compileNativeLoop(graph, id, { once: true }), loop = compileNativeLoop(graph, id, {});
  assert.equal(once.length, 11); assert.equal(clip.fps, 60); assert.equal(clip.frames.length, 200);
  assert.notEqual(once, loop); assert.equal(compileNativeLoop(graph, id, { once: true }), once);
  for (const [frameIndex, frame] of clip.frames.entries()) for (const [index, [, matrix, color]] of frame.entries()) {
    assert.equal(once[index].samples[frameIndex].transform, `matrix(${graph.matrices[matrix].join(' ')})`);
    assert.equal(once[index].samples[frameIndex].color, color);
    assert.equal(nativeMotionFrame(once[index], (frameIndex + 0.25) * 1000 / clip.fps), frameIndex);
  }
  for (const elapsed of [4000, 60000, 3600000]) assert.equal(nativeMotionFrame(once[0], elapsed), 199);
  assert.equal(nativeMotionFrame(loop[0], 4000), 40);
});

test('reduced motion settles one-shots at their last pose and preserves existing loop first-pose policy', () => {
  const once = compileNativeLoop(graph, graph.exports[root], { first: 3, last: 34, once: true })[0];
  const loop = compileNativeLoop(graph, graph.exports[root], { first: 3, last: 34 })[0];
  assert.equal(nativeMotionFrame(once, 0, true), 31); assert.equal(nativeMotionFrame(loop, 0, true), 0);
  const fixedVisibility = nativeVisibilityTrack(32, 60, 31, true), cyclingVisibility = nativeVisibilityTrack(32, 60, 31);
  assert.notEqual(fixedVisibility, cyclingVisibility); assert.equal(fixedVisibility.once, true); assert.equal(cyclingVisibility.once, false);
  assert.equal(nativeMotionFrame(fixedVisibility, 10000), 31);
  assert.equal(fixedVisibility.samples[31].visible, true);
  for (const elapsed of [-1, NaN, Infinity, Number.MAX_VALUE]) assert.throws(() => nativeMotionFrame(loop, elapsed), /motion clock/);
});

test('interactive one-shot rendering keeps one action tree and all source color definitions', () => {
  const svg = new NativeUI(graph).render(1024, 576, [{ name: root, x: 512, y: 288 }], {
    loops: new Map([[root, { once: true }]]), actions: new Map([[`${root}/ok_button`, 'got-it']]),
  });
  assert.equal([...svg.matchAll(/data-native-motion=/g)].length, 11);
  assert.equal([...svg.matchAll(/data-action="got-it"/g)].length, 1);
  const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) assert.ok(ids.has(match[1]), match[1]);
  assert.ok(!/NaN|Infinity/.test(svg));
});

test('shared baked poses preserve every loop and one-shot visibility sample', () => {
  const selected = [0, 1, 5, 8];
  for (const once of [false, true]) {
    const track = nativeVisibilityTrack(9, 60, selected, once);
    assert.equal(nativeVisibilityTrack(9, 60, [8, 0, 5, 1, 0], once), track);
    for (let frame = 0; frame < 9; frame++) {
      assert.equal(track.samples[nativeMotionFrame(track, (frame + 0.25) * 1000 / 60)].visible, selected.includes(frame));
    }
    assert.equal(track.samples[nativeMotionFrame(track, 1000, true)].visible, true);
    assert.equal(track.samples[nativeMotionFrame(track, 1000)].visible, once || selected.includes(60 % 9));
  }
  for (const frames of [[], [-1], [9], [0.5], [NaN]]) assert.throws(() => nativeVisibilityTrack(9, 60, frames), /visibility track/);
});
