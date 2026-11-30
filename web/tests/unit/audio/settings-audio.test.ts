import assert from 'node:assert/strict';
import test from 'node:test';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { AudioSystem } from '../../../src/platform/audio/audio';
import { settingsAudioLevel } from '../../../src/ui/settings/settings-layout';

test('pause and mute stop fallback shots and repeated intro playback; active effect gains follow the slider', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const elements: FakeAudio[] = [];
  class FakeAudio {
    volume = 1; loop = false; paused = true; currentTime = 0;
    constructor(public src: string) { elements.push(this); }
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
    addEventListener() {}
  }
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  try {
    const audio = new AudioSystem();
    audio.studio.configure = () => {}; audio.studio.resume = () => {}; audio.studio.unlock = () => {}; audio.studio.pause = () => {};
    audio.unlock(); Object.assign(audio, { lastShot: -100 }); audio.shot();
    assert.ok(elements.slice(2).some(element => !element.paused));
    audio.pause();
    assert.ok(elements.every(element => element.paused));
    // Native bindings are injected after their separate manifest validation.
    Object.assign(audio, { native: { sounds: { Brawl_intro: { path: '/assets/intro.ogg', volume: 0.5 } }, voices: {}, music: {} } });
    audio.setState('intro'); audio.intro('Brawl_intro');
    const intro = elements.at(-1)!;
    assert.equal(intro.paused, false);
    audio.soundVolume = 0.8; audio.apply();
    assert.equal(intro.volume, 0.4);
    audio.pause(); audio.apply();
    assert.equal(intro.paused, false);
    audio.pause();
    assert.equal(intro.paused, true, 'resumed intro remains covered by later pauses');
    audio.apply(); audio.sound = false; audio.apply();
    assert.equal(intro.paused, true);
    audio.sound = true; audio.soundVolume = 0; audio.apply();
    assert.equal(intro.paused, true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'Audio', original); else Reflect.deleteProperty(globalThis, 'Audio');
  }
});

test('legacy audio values migrate without writing storage; independent values survive reload', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved = JSON.stringify({ version: 1, volume: 0.7, music: false });
  let writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved, setItem: (_: string, value: string) => { saved = value; writes++; }
  } });
  try {
    const store = new ProfileStore();
    assert.equal(writes, 0);
    assert.equal(store.value.soundVolume, 0.7); assert.equal(store.value.musicVolume, 0.7);
    assert.equal(settingsAudioLevel(store.value, 'music'), 0);
    store.value.soundVolume = 0.18; store.value.musicVolume = 0.91;
    assert.equal(store.save(), true);
    const reloaded = new ProfileStore();
    assert.equal(reloaded.value.soundVolume, 0.18); assert.equal(reloaded.value.musicVolume, 0.91);
    saved = JSON.stringify({ version: 1, volume: 3, soundVolume: -2, musicVolume: 'invalid' });
    const clamped = new ProfileStore();
    assert.equal(clamped.value.volume, 1); assert.equal(clamped.value.soundVolume, 0); assert.equal(clamped.value.musicVolume, 1);
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old); else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('music elements and studio effects receive separate levels; legacy setter still sets both', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const elements: FakeAudio[] = [];
  class FakeAudio {
    volume = 1; loop = false; paused = true;
    constructor(public src: string) { elements.push(this); }
    pause() { this.paused = true; } play() { this.paused = false; return Promise.resolve(); }
  }
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  try {
    const audio = new AudioSystem(); let effectsLevel = -1;
    audio.studio.configure = (_enabled, volume) => { effectsLevel = volume; };
    audio.studio.resume = () => {}; audio.studio.unlock = () => {};
    audio.soundVolume = 0.2; audio.musicVolume = 0.8; audio.unlock();
    assert.equal(effectsLevel, 0.2); assert.equal(elements[0].volume, 0.8 * 0.45);
    audio.soundVolume = 0.6; audio.apply();
    assert.equal(effectsLevel, 0.6); assert.equal(elements[0].volume, 0.8 * 0.45);
    audio.music = false; audio.apply(); assert.equal(elements[0].paused, true);
    audio.volume = 0.4; assert.equal(audio.soundVolume, 0.4); assert.equal(audio.musicVolume, 0.4);
  } finally {
    if (old) Object.defineProperty(globalThis, 'Audio', old); else Reflect.deleteProperty(globalThis, 'Audio');
  }
});

test('selected lobby music keeps source gain and looping through mute, unlock and battle transitions', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const elements: FakeAudio[] = [];
  class FakeAudio {
    volume = 1; loop = false; paused = true;
    constructor(public src: string) { elements.push(this); }
    getAttribute(name: string) { return name === 'src' ? this.src : null; }
    pause() { this.paused = true; } play() { this.paused = false; return Promise.resolve(); }
  }
  Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
  try {
    const audio = new AudioSystem();
    audio.studio.configure = () => {}; audio.studio.resume = () => {}; audio.studio.unlock = () => {};
    audio.musicVolume = 0.8;
    audio.setMenuMusic({ path: '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg', volume: 0.6, loop: true });
    assert.equal(elements[0].paused, true, 'theme selection does not bypass the browser gesture gate');
    assert.equal(elements[0].volume, 0.48); assert.equal(elements[0].loop, true);
    audio.music = false; audio.unlock(); assert.equal(elements[0].paused, true);
    audio.music = true; audio.apply(); assert.equal(elements[0].paused, false);
    audio.setState('battle'); assert.equal(elements[0].paused, true); assert.equal(elements[1].paused, false);
    audio.setState('menu'); assert.equal(elements[0].paused, false); assert.equal(elements[1].paused, true);
    audio.musicVolume = 0.25; audio.apply(); assert.equal(elements[0].volume, 0.15);
    assert.throws(() => audio.setMenuMusic({ path: '/assets/test.ogg', volume: NaN, loop: true }), /invalid/);
  } finally {
    if (old) Object.defineProperty(globalThis, 'Audio', old); else Reflect.deleteProperty(globalThis, 'Audio');
  }
});
