import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nativeViewport } from '../../../src/ui/core/native-viewport';

const FIXTURES = JSON.parse(readFileSync(new URL('../../../../research/native/viewport/fixtures.json', import.meta.url), 'utf8'));

test('Viewport matches both original ARM64 scale slices and the stage setter', () => {
  assert.equal(FIXTURES.status, 'passed');
  assert.equal(FIXTURES.cases.length, 256);
  for (const fixture of FIXTURES.cases) {
    const d = fixture.device;
    assert.deepEqual(nativeViewport(d.width, d.height, d.left, d.right), fixture.result, JSON.stringify(d));
  }
});

test('Viewport rejects an invalid full device snapshot', () => {
  for (const input of [[0, 720], [1280, 0], [NaN, 720], [1280.5, 720], [1280, 720, -1], [1280, 720, 800, 480]]) {
    assert.throws(() => nativeViewport(input[0], input[1], input[2], input[3]), /Invalid native viewport/);
  }
});

test('Native ceil predicate retains the narrow transition between scale policies', () => {
  assert.equal(nativeViewport(1025, 576).scale, 1025 / 1024);
  assert.equal(nativeViewport(1025, 576).height, 576);
  assert.equal(nativeViewport(1026, 576).scale, 1);
});
