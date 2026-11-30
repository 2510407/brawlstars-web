import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioSystem } from '../../../src/platform/audio/audio';
import { SETTINGS_SLIDER_AUDIO_BUILD as tick } from '../../../src/platform/audio/settings-slider-audio-build';

test('source slider sound respects unlock and SFX preferences and recovers after playback rejection', async () => {
  const oldAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const oldFetch = globalThis.fetch;
  const elements: FakeAudio[] = [];
  let rejectNext = false;
  class FakeAudio extends EventTarget {
    volume = 1; playbackRate = 1; loop = false; paused = true; plays = 0;
    constructor(public src: string) { super(); elements.push(this); }
    pause() { this.paused = true; }
    play() { this.plays++; this.paused = false; return rejectNext ? (rejectNext = false, Promise.reject(new Error('media unavailable'))) : Promise.resolve(); }
  }
  const manifest = { sounds: { Existing: { path: '/existing.ogg', volume: 0.4 } }, voices: {}, music: {} };
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  globalThis.fetch = async () => ({ ok: true, json: async () => manifest }) as Response;
  try {
    const audio = new AudioSystem();
    audio.studio.load = async () => {}; audio.studio.unlock = () => {};
    audio.studio.configure = () => {}; audio.studio.resume = () => {};
    await audio.load();
    assert.equal('SliderTick' in manifest.sounds, false, 'shared manifest is not mutated');
    audio.requireEffects([tick.name, 'Existing']);
    assert.equal(audio.effect(tick.name), undefined, 'locked audio stays silent');
    audio.music = false; audio.soundVolume = 0.7; audio.musicVolume = 0.1;
    audio.unlock();
    rejectNext = true;
    const failed = audio.effect(tick.name)!;
    assert.equal(failed.src, tick.file.path);
    assert.equal(failed.volume, 0.7 * tick.reference.volume);
    assert.equal(failed.playbackRate, 1);
    await Promise.resolve();
    const recovered = audio.effect(tick.name)!;
    assert.notEqual(recovered, failed, 'a failed media instance does not block the next change');
    assert.equal(elements.filter(element => element.src === tick.file.path).length, 2);
    audio.sound = false;
    assert.equal(audio.effect(tick.name), undefined, 'music preferences cannot enable muted effects');
    audio.pause();
    assert.equal(recovered.paused, true, 'active slider sound participates in audio cleanup');
  } finally {
    globalThis.fetch = oldFetch;
    if (oldAudio) Object.defineProperty(globalThis, 'Audio', oldAudio); else Reflect.deleteProperty(globalThis, 'Audio');
  }
});

test('a conflicting SliderTick manifest identity is rejected', async () => {
  const oldAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const oldFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: class {} });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ sounds: { SliderTick: { path: '/wrong.ogg', volume: 0.2 } } }) }) as Response;
  try { await assert.rejects(new AudioSystem().load(), /slider sound identity changed/); }
  finally {
    globalThis.fetch = oldFetch;
    if (oldAudio) Object.defineProperty(globalThis, 'Audio', oldAudio); else Reflect.deleteProperty(globalThis, 'Audio');
  }
});
