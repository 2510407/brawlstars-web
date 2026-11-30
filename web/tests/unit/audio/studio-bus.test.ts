import assert from 'node:assert/strict';
import test from 'node:test';
import { studioBusVolume } from '../../../src/platform/audio/studio-bus';

test('Source SFX volume rejects invalid complete settings snapshots', () => {
  for (const value of [NaN, Infinity, -Infinity, -.001, 1.001]) assert.throws(() => studioBusVolume(value), /Invalid Studio bus volume/);
});

test('Source SFX knob is silent at zero, continuous and monotonic through its authored junction', () => {
  assert.equal(studioBusVolume(0).gain, 0); assert.equal(studioBusVolume(1).gain, 1);
  const values = Array.from({ length: 1001 }, (_, i) => studioBusVolume(i / 1000).gain);
  assert.ok(values.every((value, index) => index === 0 || value >= values[index - 1]));
  assert.ok(Math.abs(studioBusVolume(.05 - 1e-7).gain - studioBusVolume(.05 + 1e-7).gain) < 1e-5);
});
