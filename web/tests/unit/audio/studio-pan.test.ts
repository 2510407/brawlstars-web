import assert from 'node:assert/strict';
import test from 'node:test';
import { studioPanMatrix, validateStudioPan } from '../../../src/platform/audio/studio-pan';
import { STUDIO_AUDIO } from '../../../src/platform/audio/studio-audio-source';

test('Pan rejects a changed complete channel binding before graph allocation', () => {
  const manifest = structuredClone(STUDIO_AUDIO);
  const event = Object.values(manifest.events).find(event => event.channels === 1)!; event.channels = 2;
  assert.throws(() => validateStudioPan(manifest), /channel binding mismatch/);
  assert.throws(() => studioPanMatrix(event.eventGuid, 2), /Invalid Studio Pan snapshot/);
});

test('Pan rejects unknown events and malformed channel counts', () => {
  const guid = Object.keys(STUDIO_AUDIO.events)[0];
  for (const count of [NaN, 0, -1, 1.5, 3, Infinity]) assert.throws(() => studioPanMatrix(guid, count), /Invalid Studio Pan snapshot/);
  assert.throws(() => studioPanMatrix('unknown', 1), /Invalid Studio Pan snapshot/);
});
