import assert from 'node:assert/strict';
import test from 'node:test';
import { STUDIO_AUDIO, studioEvent, studioModulation, studioRandom, validateStudioManifest } from '../../../src/platform/audio/studio-audio-source';

const source = Object.values(STUDIO_AUDIO.events)[0];
const reference = { bank: source.bank, soundEvent: source.componentEvents[0], params: [] };
test('Studio source requires exact build, GUID, bank, suffix and zero parameters', () => {
  validateStudioManifest(STUDIO_AUDIO); assert.equal(studioEvent(reference), source);
  for (const invalid of [{ ...reference, bank: 'wrong' }, { ...reference, soundEvent: reference.soundEvent.split(' | ')[0] }, { ...reference, params: [1] }]) assert.throws(() => studioEvent(invalid));
  const altered = structuredClone(STUDIO_AUDIO); Object.values(altered.events)[0].frames++;
  assert.throws(() => validateStudioManifest(altered));
  assert.throws(() => validateStudioManifest(STUDIO_AUDIO, { ...STUDIO_AUDIO.build, version: 'changed' }));
});
test('Studio modulation uses source frames, volume range and percentage pitch mapping', () => {
  for (const event of Object.values(STUDIO_AUDIO.events)) {
    const lo = studioModulation(event, 0, 0), hi = studioModulation(event, 1, 1);
    assert.ok(lo.gain > 0 && lo.gain < hi.gain && hi.gain <= 1);
    assert.ok(lo.rate > .5 && hi.rate < 2 && lo.rate < hi.rate);
    assert.equal(event.loopCount, 0); assert.equal(event.sampleRate, 48000);
    assert.throws(() => studioModulation(event, NaN, .5)); assert.throws(() => studioModulation(event, 2, .5));
  }
  assert.throws(() => studioRandom([0, 0, 0, 0]));
});
