import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { compileNativeLoop, nativeMotionFrame } from '../../../src/ui/core/native-motion';
import { recordsInformationNative, RECORDS_BUILD } from '../../../src/ui/progression/native-records';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/records/ui.json', import.meta.url), 'utf8')) as NativeData;

test('Records information preserves the complete source and plays its eight independent nodes once', () => {
  const before = JSON.stringify(graph), native = recordsInformationNative(new NativeUI(graph)), id = graph.exports.records_info_screen_center;
  const original = graph.clips[id], accountChild = original.names.indexOf('max_rewards');
  assert.equal(original.frames.length, 63); assert.equal(original.fps, 60);
  assert.equal(original.labels[RECORDS_BUILD.information.soundLabel], 0);
  const tracks = compileNativeLoop(native.data, id, { first: 0, last: 62, once: true });
  assert.equal(tracks.length, 8);
  for (let frame = 0; frame < 63; frame++) {
    const placements = original.frames[frame].filter(([index]) => index !== accountChild);
    placements.forEach(([, matrix, color], index) => {
      assert.equal(tracks[index].samples[frame].transform, `matrix(${graph.matrices[matrix].join(' ')})`);
      assert.equal(tracks[index].samples[frame].color, color);
    });
  }
  assert.equal(nativeMotionFrame(tracks[0], 0, false), 0);
  assert.equal(nativeMotionFrame(tracks[0], 1000, false), 60);
  assert.equal(nativeMotionFrame(tracks[0], 1100, false), 62);
  assert.equal(nativeMotionFrame(tracks[0], 10000, false), 62);
  assert.equal(nativeMotionFrame(tracks[0], 0, true), 62);
  assert.equal(JSON.stringify(graph), before, 'the published graph is not pruned or mutated');
});

test('Records information rejects changed source timeline metadata', () => {
  const id = graph.exports.records_info_screen_center;
  const changed = { ...graph, clips: { ...graph.clips, [id]: { ...graph.clips[id], fps: 30 } } };
  assert.throws(() => recordsInformationNative(new NativeUI(changed)), /timeline changed/);
});
