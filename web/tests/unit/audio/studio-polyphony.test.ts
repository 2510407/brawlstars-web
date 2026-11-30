import test from 'node:test';
import assert from 'node:assert/strict';
import { studioVictims, studioReleaseWindow } from '../../../src/platform/audio/studio-polyphony';

test('Malformed voice snapshots reject before any existing state changes', () => {
  const voices = [{ id: 1, serial: 4, state: 3 }, { id: 2, serial: 5, state: 5 }], before = structuredClone(voices);
  for (const invalid of [[...voices, { id: 1, serial: 6, state: 3 }], [{ id: 9, serial: NaN, state: 3 }], [{ id: 9, serial: 4, state: Infinity }]]) assert.throws(() => studioVictims(invalid, 3));
  assert.throws(() => studioVictims(voices, 0)); assert.throws(() => studioVictims(voices, 3, 4)); assert.deepEqual(voices, before);
});
test('Release windows retain the source ramp and require a real finite mix snapshot', () => {
  const result = studioReleaseWindow(1.1, 48000, 256);
  assert.equal(Math.round((result.end - result.begin) * 48000), 64); assert.equal(result.quantumFrames, 256); assert.ok(result.begin >= 1.1);
  for (const [time, rate, quantum] of [[NaN, 48000, 128], [1, 0, 128], [1, 48000, 0], [-1, 48000, 128]]) assert.throws(() => studioReleaseWindow(time, rate, quantum));
});
