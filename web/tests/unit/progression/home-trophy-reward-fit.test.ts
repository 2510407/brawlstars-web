import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fitHomeReward, homeRewardPosition, homeRewardScale, type RewardBounds } from '../../../src/ui/lobby/home-trophy-reward-fit';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

test('home reward fit arithmetic matches all bounded ARM64 outputs bit for bit', () => {
  const report = JSON.parse(readFileSync(new URL('../../../../research/native/ranked-lobby-audit/league-reward-fit-oracle.json', import.meta.url), 'utf8'));
  const bits = (value: number) => { const bytes = new DataView(new ArrayBuffer(4)); bytes.setFloat32(0, value, true); return `0x${bytes.getUint32(0, true).toString(16).padStart(8, '0')}`; };
  const rectangle = (value: Record<string, {value: number}>) => ['firstX', 'firstY', 'secondX', 'secondY'].map(key => value[key].value) as unknown as RewardBounds;
  assert.equal(report.fixtures.length, 4);
  for (const fixture of report.fixtures) {
    const input = fixture.syntheticInputs, actual = fixture.actual;
    assert.deepEqual(fixture.exactFloat32BitsMatch, { scaleSetterS0: true, positionS0: true, positionS1: true, returnS0EqualsScaleSetterS0: true });
    const scale = homeRewardScale(input.placeholderWidth.value, input.placeholderHeight.value, input.childWidth.value, input.childHeight.value);
    const position = homeRewardPosition(rectangle(input.placeholderInParent), rectangle(input.childAfterScale));
    assert.equal(bits(scale), actual.scaleSetterS0.s0BitsHex, fixture.name);
    assert.equal(bits(position.x), actual.positionSetterS0S1.s0BitsHex, fixture.name);
    assert.equal(bits(position.y), actual.positionSetterS0S1.s1BitsHex, fixture.name);
  }
});

test('graph bounds adapter keeps a non-centered icon inside its source placeholder', () => {
  const result = fitHomeReward([-50, -40, 50, 40], [-10, -20, 30, 20]);
  assert.deepEqual(result, {scale: 2, x: -20, y: 0});
  assert.throws(() => fitHomeReward([0, 0, 0, 1], [0, 0, 1, 1]), /positive/);
  assert.throws(() => homeRewardScale(Infinity, 1, 1, 1), /finite/);
});

test('selected source frames have separate bounds without changing cached default geometry', () => {
  const graph = {
    source: {unresolved: []}, exports: {icon: 0},
    clips: {0: {children: [1, 2], frames: [[[0, 0, 0]], [[1, 1, 0]]]}},
    shapes: {1: [{vertices: [[0, 0], [10, 0], [10, 10], [0, 10]]}], 2: [{vertices: [[0, 0], [20, 0], [20, 30], [0, 30]]}]},
    matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 5, -2]], colors: [[255, 255, 255, 255, 0, 0, 0]],
  } as unknown as NativeData;
  const native = new NativeUI(graph);
  assert.deepEqual(native.sourceBounds(0), [0, 0, 10, 10]);
  assert.deepEqual(native.sourceBounds(0, 1), [5, -2, 25, 28]);
  assert.deepEqual(native.sourceBounds(0), [0, 0, 10, 10]);
  assert.throws(() => native.sourceBounds(0, 2), /invalid/);
});
