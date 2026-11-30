import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createScrollTween, fusedMultiplyAdd32, stepScrollTween } from '../../../src/ui/core/native-scroll-tween';

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/brawler-selector-audit/current-owner/scrollbar-inputs/scroll-solver-native/oracle-results.json', import.meta.url), 'utf8'));
const bits = (value: number) => {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setFloat32(0, value, false);
  return new DataView(buffer).getUint32(0, false);
};

test('matches native output bits, elapsed reset, and active flag for all oracle cases', () => {
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.caseCount, 16);
  for (const [index, row] of oracle.cases.entries()) {
    const tween = createScrollTween(row.starts, row.targets, row.duration);
    const stepped = stepScrollTween({ ...tween, elapsed: Math.fround(row.elapsed) }, row.delta);
    assert.deepEqual(stepped.value.map(bits), row.resultBits, `oracle case ${index}`);
    assert.equal(stepped.active, !row.finished, `active case ${index}`);
    assert.equal(stepped.elapsed, row.finished ? 0 : Math.fround(Math.fround(row.elapsed) + Math.fround(row.delta)), `elapsed case ${index}`);
  }
});

test('fused arithmetic preserves the exact product residual lost by separate float32 operations', () => {
  const a = Math.fround(1 + 2 ** -23);
  const b = Math.fround(1 - 2 ** -23);
  const c = -1;
  const unfused = Math.fround(Math.fround(a * b) + c);
  assert.equal(unfused, 0);
  assert.equal(bits(fusedMultiplyAdd32(a, b, c)), bits(-(2 ** -46)));
});

test('rejects nonfinite and out-of-range float32 inputs', () => {
  assert.throws(() => createScrollTween([0, 0, 0], [1, 1, 1], Infinity), RangeError);
  assert.throws(() => stepScrollTween(createScrollTween([0, 0, 0], [1, 1, 1], 1), NaN), RangeError);
});

test('fused zero product retains a negative zero when both summed terms are negative zero', () => {
  assert.equal(bits(fusedMultiplyAdd32(-0, 1, -0)), 0x80000000);
  assert.equal(bits(fusedMultiplyAdd32(1, -0, -0)), 0x80000000);
  assert.equal(bits(fusedMultiplyAdd32(-0, -1, -0)), 0);
  assert.equal(bits(fusedMultiplyAdd32(1, 1, -1)), 0);
});

test('fused helper matches the captured native FMADD across independent register fixtures', () => {
  const value = (raw: number) => new Float32Array(new Uint32Array([raw]).buffer)[0]!;
  assert.equal(oracle.fusedArithmetic.caseCount, 261);
  for (const row of oracle.fusedArithmetic.cases) {
    const [a, b, c] = row.operandBits.map(value);
    assert.equal(bits(fusedMultiplyAdd32(a, b, c)), row.resultBits);
  }
});
