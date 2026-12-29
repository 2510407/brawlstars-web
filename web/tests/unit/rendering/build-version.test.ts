import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { formatBuildVersion } from '../../../tools/build-version.ts';

test('build label contains version and short source revision', () => {
  assert.equal(formatBuildVersion('1.0.0', 'ee502f91303e0e18d45a0603d07419b32b621f32'), 'v1.0.0 · ee502f9');
});
test('unavailable revision is clearly labeled local', () => {
  assert.equal(formatBuildVersion('1.0.0', undefined), 'v1.0.0 · local');
});
test('invalid metadata cannot inject HTML into the build label', () => {
  assert.equal(formatBuildVersion('<script>', '<script>'), 'vunknown · local');
});
