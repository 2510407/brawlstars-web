import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/studio-audio', timeout: 120000, step: .06 };
const SOURCE = JSON.parse(await readFile('public/assets/audio/studio/manifest.json', 'utf8'));
const EVIDENCE = JSON.parse(await readFile('../research/native/studio-audio/source-audit.json', 'utf8'));
const report = { status: 'running', checks: [], errors: [], failures: [], scope: 'Actual 8-Bit weapon input and real WebAudio playback/decoded buffers. Super/hit/enemy and pressure/failure sounds are isolated source presentation fixtures. Oldest selection follows source policy 2; release uses the measured browser quantum. Spatial mixing, native scheduler/block timing and Android comparison remain open.' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript(() => {
    localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: '8bit', mode: 'GemGrab', name: 'Studio source' }));
    window.__studioStarts = []; window.__studioDecodes = []; window.__studioAutomation = []; window.__studioStops = [];
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...args) { if (this instanceof AudioBufferSourceNode) this.__studioGain = target; return connect.call(this, target, ...args); };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const b = this.buffer;
      window.__studioStarts.push({ frames: b?.length, channels: b?.numberOfChannels, sampleRate: b?.sampleRate, rate: this.playbackRate.value, gain: this.__studioGain?.gain?.value, time: this.context.currentTime });
      return start.apply(this, args);
    };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...args) { window.__studioStops.push({ source: this, when: args[0] }); return stop.apply(this, args); };
    for (const name of ['setValueAtTime', 'linearRampToValueAtTime']) { const original = AudioParam.prototype[name]; AudioParam.prototype[name] = function (value, time) { window.__studioAutomation.push({ param: this, name, value, time }); return original.call(this, value, time); }; }
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const b = await decode.apply(this, args); let peak = 0;
      for (let c = 0; c < b.numberOfChannels; c++) for (const v of b.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
      window.__studioDecodes.push({ frames: b.length, channels: b.numberOfChannels, sampleRate: b.sampleRate, peak }); return b;
    };
  });
  page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout); page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const first = Object.values(SOURCE.events)[0];
  await page.route(`**${first.path}`, async route => { const response = await route.fetch(), bytes = Buffer.from(await response.body()); bytes[0] ^= 1; await route.fulfill({ response, body: bytes }); }, { times: 1 });
  await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(), /Studio sample identity mismatch/);
  const rejected = await page.evaluate(() => ({ match: window.__brawl.match, diagnostics: window.__brawl.audio.studio.diagnostics }));
  assert.equal(rejected.match, null); assert.deepEqual(rejected.diagnostics.ready, []);
  report.checks.push({ name: 'Corrupt sample hash rejects the complete acquisition before match commit', ...rejected });
  await page.locator('dialog[open] [data-action=close]').first().click(); await page.locator('[data-action=play]').click(); await page.waitForFunction(() => window.__brawl.match || document.querySelector('dialog[open]'));
  assert.equal(await page.locator('dialog[open]').count(), 0, await page.locator('body').innerText()); await page.waitForSelector('.match-screen');
  const ready = await page.evaluate(() => ({ diagnostics: window.__brawl.audio.studio.diagnostics, decoded: window.__studioDecodes }));
  assert.equal(ready.diagnostics.ready.length, 3); assert.deepEqual(ready.diagnostics.errors, []); assert.ok(ready.diagnostics.mixFrames >= 64); assert.equal(ready.diagnostics.polyphony, 'source-policy-2-oldest');
  for (const event of Object.values(SOURCE.events)) { const decoded = ready.decoded.find(b => b.frames === event.frames && b.channels === event.channels); assert.ok(decoded, event.sampleName); assert.equal(decoded.sampleRate, event.sampleRate); assert.ok(decoded.peak > 0); }
  report.checks.push({ name: 'Retry decodes all three original samples with exact FSB frame/channel/rate counts and nonzero signal', ...ready });
  const decodedHashes = await page.evaluate(async () => {
    const manifest = await (await fetch('/assets/audio/studio/manifest.json')).json(), rows = [], audio = new AudioContext({ sampleRate: 48000 });
    try { for (const event of Object.values(manifest.events)) {
      const buffer = await audio.decodeAudioData(await (await fetch(event.path)).arrayBuffer()), data = new Float32Array(buffer.length * buffer.numberOfChannels);
      for (let c = 0; c < buffer.numberOfChannels; c++) { const channel = buffer.getChannelData(c); for (let i = 0; i < buffer.length; i++) data[i * buffer.numberOfChannels + c] = channel[i]; }
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data.buffer))].map(v => v.toString(16).padStart(2, '0')).join(''); rows.push({ guid: event.eventGuid, sha256: digest });
    } } finally { await audio.close(); } return rows;
  });
  for (const row of decodedHashes) assert.equal(row.sha256, EVIDENCE.audioPackets.find(e => e.guid === row.guid).pcmSha256);
  report.checks.push({ name: 'Every browser-decoded PCM float matches the FSB decoder output byte for byte', rows: decodedHashes });
  const envelope = await page.evaluate(async () => {
    const { studioReleaseWindow } = await import('/src/platform/audio/studio-polyphony.ts');
    const rate = 48000, quantum = window.__brawl.audio.studio.diagnostics.mixFrames, frames = quantum + 256, context = new OfflineAudioContext(1, frames, rate);
    const source = context.createBufferSource(), buffer = context.createBuffer(1, frames, rate), gain = context.createGain(); buffer.getChannelData(0).fill(1); source.buffer = buffer;
    const release = studioReleaseWindow(0, rate, quantum); gain.gain.value = .8; gain.gain.setValueAtTime(.8, release.begin); gain.gain.linearRampToValueAtTime(0, release.end); source.connect(gain); gain.connect(context.destination); source.start(); source.stop(release.end);
    const rendered = (await context.startRendering()).getChannelData(0); let maximumError = 0, tailPeak = 0;
    const begin = Math.round(release.begin * rate), end = Math.round(release.end * rate);
    for (let i = 0; i < end; i++) maximumError = Math.max(maximumError, Math.abs(rendered[i] - (i <= begin ? .8 : .8 * (end - i) / 64)));
    for (let i = end; i < frames; i++) tailPeak = Math.max(tailPeak, Math.abs(rendered[i]));
    source.disconnect(); gain.disconnect(); return { rate, quantum, begin, end, rampFrames: end - begin, maximumError, tailPeak, fixture: 'Synthetic constant signal through real OfflineAudioContext, not native FMOD PCM' };
  });
  assert.equal(envelope.rampFrames, 64); assert.ok(envelope.maximumError < 1e-6); assert.equal(envelope.tailPeak, 0);
  report.checks.push({ name: 'Real offline WebAudio rendering retains the 64-frame linear end ramp and silent tail', ...envelope });
  await page.evaluate(() => {
    const { match: m, renderer: r } = window.__brawl;
    window.__studioStep = m.step.bind(m); m.step = (_dt, input) => { if (input?.shoot) window.__studioInput = structuredClone(input); };
    m.time = m.presentationTime = 5; m.events.length = m.bullets.length = m.areas.length = m.pickups.length = 0;
    for (const row of m.grid.cells) row.fill('.'); m.grid.revision++;
    for (const f of m.fighters) Object.assign(f, { x: 2 + f.id, y: 2, hp: 10000, maxHp: 10000, shield: 0, statuses: [], cooldown: 9999, nextThink: Infinity, path: [], target: null, lastCombat: 5, burst: null, dash: null });
    Object.assign(m.player, { x: m.grid.width / 2, y: m.grid.height * .65, cooldown: 0, ammo: 3, superCharge: 1 });
    r.effectGraphics.clear(); r.effectGraphics.unresolved.clear(); window.__brawl.audio.studio.clear(); window.__studioStarts = [];
  });
  await page.mouse.click(800, 280, { delay: 100 }); await page.waitForFunction(() => !!window.__studioInput);
  await page.evaluate(dt => { const { match: m, renderer: r } = window.__brawl; window.__studioStep(dt, window.__studioInput); r.render(dt, m, null, false, false); }, CONFIG.step);
  for (let i = 0; i < 25; i++) { await page.waitForTimeout(CONFIG.step * 1000); await page.evaluate(dt => { const { match: m, renderer: r } = window.__brawl; window.__studioStep(dt); r.render(dt, m, null, false, false); }, CONFIG.step); }
  const weapon = await page.evaluate(() => ({ starts: window.__studioStarts, shots: window.__brawl.match.events.filter(e => e.type === 'shot' && e.visual?.kind === 'attack').length, fx: window.__brawl.renderer.effectGraphics.diagnostics, audio: window.__brawl.audio.studio.diagnostics }));
  const attack = Object.values(SOURCE.events).find(e => e.sound === '8bit_atk');
  assert.ok(weapon.shots > 1); assert.equal(weapon.starts.filter(s => s.frames === attack.frames).length, weapon.shots); assert.deepEqual(weapon.fx.unresolved, []); assert.deepEqual(weapon.audio.errors, []);
  assert.ok(weapon.starts.every(s => s.gain > 0 && s.rate > .5 && s.rate < 2));
  report.checks.push({ name: 'Actual ordinary weapon input produces source burst shots and one real pitched WebAudio source per shot', ...weapon });
  await page.screenshot({ path: `${CONFIG.output}/8bit-weapon.png` });
  const fixtures = await page.evaluate(async () => {
    const { match: m, renderer: r, audio } = window.__brawl, fx = r.effectGraphics; const rows = [];
    for (const name of ['arcade_def_atk_red', 'arcade_def_ulti_atk', 'arcade_def_ulti_atk_red', 'arcade_def_atk_hit', 'arcade_def_atk_hit_red']) {
      fx.clear(); fx.unresolved.clear(); m.events.length = 0; audio.studio.clear(); window.__studioStarts = [];
      fx.start(name, m.presentationTime, new r.arena.position.constructor(m.player.x, 0, m.player.y), 0, true, undefined, 0, false);
      m.presentationTime += .01; fx.update(m, r.camera, new Map());
      rows.push({ name, starts: structuredClone(window.__studioStarts), diagnostics: fx.diagnostics });
    }
    return rows;
  });
  assert.equal(fixtures.length, 5); assert.ok(fixtures.every(row => row.starts.length === 1 && row.diagnostics.unresolved.length === 0));
  report.checks.push({ name: 'Declared isolated Super/hit/enemy FX fixtures dispatch the correct source events', rows: fixtures });
  const pressure = await page.evaluate(async () => {
    const { audio, renderer: r } = window.__brawl, studio = audio.studio, part = r.effectGraphics.requiredStudioSounds.find(p => p.soundEvent.startsWith('{5422'));
    const weaponPart = r.effectGraphics.requiredStudioSounds.find(p => p.soundEvent.startsWith('{e929'));
    studio.clear(); const accepted = []; let foreign;
    for (let i = 0; i < 3; i++) { accepted.push(studio.play(part)); await new Promise(resolve => setTimeout(resolve, 350)); }
    studio.play(weaponPart); foreign = [...studio.voices].at(-1);
    const old = [...studio.voices].filter(v => v.guid === '54220d49-5a0a-4906-9684-fabcd9a0a191'), oldest = old[0], before = studio.diagnostics;
    window.__studioAutomation = []; window.__studioStops = []; accepted.push(studio.play(part));
    const immediate = studio.diagnostics, states = old.map(v => ({ id: v.id, serial: v.serial, state: v.state }));
    const automation = window.__studioAutomation.filter(v => v.param === oldest.gain.gain).map(({ name, value, time }) => ({ name, value, time }));
    const stops = window.__studioStops.filter(v => v.source === oldest.source).map(v => v.when), foreignState = foreign.state;
    const voiceDeadlines = [...studio.voices].map(v => ({ id: v.id, guid: v.guid, end: v.end })), clock = studio.context.currentTime;
    await new Promise(resolve => setTimeout(resolve, 100));
    const after = studio.diagnostics; studio.clear(); return { accepted, before, immediate, after, states, automation, stops, foreignState, oldestId: oldest.id, sampleRate: studio.context.sampleRate, voiceDeadlines, clock };
  });
  assert.deepEqual(pressure.accepted, [true, true, true, true]); assert.equal(pressure.before.active, 4); assert.equal(pressure.immediate.active, 4); assert.equal(pressure.immediate.fading, 1); assert.equal(pressure.immediate.totalNodes, 5);
  assert.equal(pressure.states[0].state, 5); assert.ok(pressure.states.slice(1).every(v => v.state === 3)); assert.equal(pressure.foreignState, 3); assert.equal(pressure.after.fading, 0);
  assert.deepEqual(pressure.automation.map(v => v.name), ['setValueAtTime', 'linearRampToValueAtTime']); assert.equal(pressure.automation[1].value, 0); assert.equal(pressure.stops[0], pressure.automation[1].time);
  assert.equal(Math.round((pressure.automation[1].time - pressure.automation[0].time) * pressure.sampleRate), 64); assert.deepEqual(pressure.after.errors, []);
  report.checks.push({ name: 'At the source cap the fourth Super starts, the oldest same-GUID voice fades for 64 frames, and another event remains active', ...pressure });
  const allocation = await page.evaluate(async () => {
    const { audio, renderer: r } = window.__brawl, studio = audio.studio, part = r.effectGraphics.requiredStudioSounds.find(p => p.soundEvent.startsWith('{5422'));
    studio.clear(); studio.play(part); await new Promise(resolve => setTimeout(resolve, 350));
    const random = [...studio.randomState], serial = studio.serial, original = studio.context.createGain;
    studio.context.createGain = () => { throw new Error('Induced gain allocation failure'); };
    let error = ''; try { studio.play(part); } catch (failure) { error = String(failure); } finally { studio.context.createGain = original; }
    const rejected = studio.diagnostics, unchanged = JSON.stringify(random) === JSON.stringify(studio.randomState) && serial === studio.serial;
    const recovered = studio.play(part); studio.clear(); const recorded = [...studio.errors]; studio.errors.clear(); return { error, rejected, unchanged, recovered, recorded };
  });
  assert.match(allocation.error, /Induced gain allocation failure/); assert.equal(allocation.rejected.active, 1); assert.equal(allocation.unchanged, true); assert.equal(allocation.recovered, true); assert.ok(allocation.recorded.some(v => v.includes('allocate/connect')));
  report.checks.push({ name: 'Gain allocation failure preserves existing voices, RNG and sequence, records the error and recovers', ...allocation });
  const lifecycle = await page.evaluate(() => {
    const { audio, renderer: r } = window.__brawl, studio = audio.studio;
    const part = r.effectGraphics.requiredStudioSounds.find(p => p.soundEvent.startsWith('{e929'));
    studio.clear(); window.__studioStarts = []; const first = studio.play(part), duplicate = studio.play(part);
    audio.pause(); const paused = studio.play(part), afterPause = studio.diagnostics;
    audio.apply(); studio.clear(); const resumed = studio.play(part);
    audio.sound = false; audio.apply(); const muted = studio.play(part), afterMute = studio.diagnostics;
    audio.sound = true; audio.apply(); studio.clear(); const restored = studio.play(part);
    let rejected = ''; try { studio.play({ ...part, bank: 'changed' }); } catch (error) { rejected = String(error); }
    return { first, duplicate, paused, afterPause, resumed, muted, afterMute, restored, rejected, starts: window.__studioStarts };
  });
  assert.equal(lifecycle.first, true); assert.equal(lifecycle.duplicate, false); assert.equal(lifecycle.paused, false); assert.equal(lifecycle.afterPause.active, 0); assert.equal(lifecycle.resumed, true); assert.equal(lifecycle.muted, false); assert.equal(lifecycle.afterMute.active, 0); assert.equal(lifecycle.restored, true); assert.match(lifecycle.rejected, /binding mismatch/);
  report.checks.push({ name: 'Cooldown, pause, mute, resume and source drift paths are exercised', ...lifecycle });
  await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
  const exit = await page.evaluate(() => window.__brawl.audio.studio.diagnostics); assert.equal(exit.active, 0); assert.deepEqual(exit.errors, []); report.checks.push({ name: 'Match exit releases all studio voices', ...exit });
  await page.evaluate(() => window.__brawl.audio.studio.dispose()); await page.waitForFunction(() => window.__brawl.audio.studio.diagnostics.state === 'closed');
  const disposed = await page.evaluate(() => window.__brawl.audio.studio.diagnostics); assert.deepEqual(disposed.ready, []); assert.deepEqual(disposed.errors, []); report.checks.push({ name: 'Dispose closes the context and releases decoded buffers', ...disposed });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
  console.log(`PASS studio audio: 3 exact decodes, ${weapon.shots} actual weapon shots, 5 declared presentation fixtures, acquisition/retry/lifecycle`);
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); await page?.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); }
