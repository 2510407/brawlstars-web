import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/studio-spatial', timeout: 120000, attackFrames: 32868 };
const native = JSON.parse(await readFile('../research/native/studio-spatial/native-fixtures.json', 'utf8'));
const expected = value => native.cases.find(row => row.input === Math.fround(value)).gain;
const report = { status: 'running', checks: [], errors: [], failures: [], scope: 'Actual menu/retry/8-Bit input and source PCM playback. Active-voice configuration and OfflineAudioContext constant signals are declared isolated mixer fixtures;Core panner/native full mixer/Android comparison remain unrun.' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript(() => {
    if (!localStorage.getItem('brawlstars.dev.profile.v1')) localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: '8bit', mode: 'GemGrab', name: 'Source SFX bus' }));
    window.__failBus = !sessionStorage.getItem('source-sfx-bus-fault-used'); window.__sourceStarts = []; window.__connections = new WeakMap();
    const allocate = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function (...args) { if (window.__failBus) { window.__failBus = false; sessionStorage.setItem('source-sfx-bus-fault-used', '1'); throw new Error('Induced SFX bus allocation failure'); } return allocate.apply(this, args); };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...args) { window.__connections.set(this, target); return connect.call(this, target, ...args); };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { window.__sourceStarts.push(this.buffer?.length); return start.apply(this, args); };
  });
  page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message)); page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(), /Induced SFX bus allocation failure/);
  const rejected = await page.evaluate(() => ({ match: window.__brawl.match, output: window.__brawl.audio.studio.output, ...window.__brawl.audio.studio.diagnostics }));
  assert.equal(rejected.match, null); assert.equal(rejected.output, null); assert.deepEqual(rejected.ready, []); assert.ok(rejected.errors.some(error => error.includes('bus allocate/connect')));
  report.checks.push({ name: 'A failed common bus allocation publishes no match, bus or PCM snapshot and records the named failure', rejected });
  await page.locator('dialog[open] [data-action=close]').first().click(); await page.locator('[data-action=play]').click();
  await page.waitForFunction(() => window.__brawl?.match?.time >= .6); assert.equal(await page.locator('dialog[open]').count(), 0);
  const ready = await page.evaluate(() => { const s = window.__brawl.audio.studio; return { ...s.diagnostics, connected: window.__connections.get(s.output) === s.context.destination }; });
  assert.equal(ready.outputGain, expected(.35)); assert.equal(ready.connected, true); assert.equal(ready.ready.length, 3);
  report.checks.push({ name: 'Retry publishes all three PCM buffers and one shared destination bus with source gain at the default knob value', ready });
  await page.mouse.click(800, 280, { delay: 0 });
  await page.waitForFunction(frames => window.__sourceStarts.includes(frames) && window.__brawl.audio.studio.voices.size > 0, CONFIG.attackFrames);
  const rows = await page.evaluate(() => {
    const s = window.__brawl.audio.studio, voices = [...s.voices], serial = s.serial, rng = [...s.randomState];
    const before = voices.map(v => ({ id: v.id, gain: v.gain.gain.value }));
    const rows = [.05, .1, .35, .5, 1].map(value => {
      s.configure(true, value);
      return { value, gain: s.output.gain.value, ids: [...s.voices].map(v => v.id), sourceGains: voices.map(v => v.gain.gain.value), routed: voices.every(v => window.__connections.get(v.gain) === v.pan.input && window.__connections.get(v.pan.output) === s.output) };
    });
    let error = ''; try { s.configure(true, NaN); } catch (failure) { error = String(failure); }
    return { before, rows, unchangedRandom: JSON.stringify(rng) === JSON.stringify(s.randomState), unchangedSerial: serial === s.serial, invalid: { error, volume: s.volume, gain: s.output.gain.value } };
  });
  assert.ok(rows.before.length > 0);
  for (const row of rows.rows) { assert.equal(row.gain, expected(row.value)); assert.deepEqual(row.ids, rows.before.map(v => v.id)); assert.deepEqual(row.sourceGains, rows.before.map(v => v.gain)); assert.equal(row.routed, true); }
  assert.equal(rows.unchangedRandom, true); assert.equal(rows.unchangedSerial, true); assert.match(rows.invalid.error, /Invalid Studio bus volume/); assert.equal(rows.invalid.gain, expected(1)); assert.equal(rows.invalid.volume, 1);
  report.checks.push({ name: 'An actual weapon voice routes through the common bus;isolated live knob changes preserve voices/source gains/RNG/serial and invalid settings change nothing', ...rows });
  const samples = Array.from({ length: 21 }, (_, index) => ({ value: index / 20, gain: expected(index / 20) }));
  const offline = await page.evaluate(async samples => {
    const { studioBusVolume } = await import('/src/platform/audio/studio-bus.ts'), results = [];
    for (const sample of samples) {
      const context = new OfflineAudioContext(1, 256, 48000), source = context.createBufferSource(), gain = context.createGain(), buffer = context.createBuffer(1, 256, 48000);
      buffer.getChannelData(0).fill(1); source.buffer = buffer; gain.gain.value = studioBusVolume(sample.value).gain; source.connect(gain); gain.connect(context.destination); source.start();
      const rendered = await context.startRendering(); let error = 0; for (const value of rendered.getChannelData(0)) error = Math.max(error, Math.abs(value - sample.gain));
      results.push({ value: sample.value, expectedGain: sample.gain, maximumPcmError: error }); source.disconnect(); gain.disconnect();
    }
    return results;
  }, samples);
  assert.ok(offline.every(row => row.maximumPcmError === 0)); report.checks.push({ name: '21 synthetic constant-signal OfflineAudioContext renders match source-derived bus gains sample for sample;not native mixer PCM', offline });
  const muted = await page.evaluate(() => { const s = window.__brawl.audio.studio; s.configure(false, .35); return s.diagnostics; }); assert.equal(muted.totalNodes, 0);
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
  await page.locator('[data-action=menu]').click(); await page.locator('[data-action=settings]').click();
  const slider = page.getByRole('slider', { name: 'Volume', exact: true }); await slider.focus(); await slider.press('Home'); await slider.press('ArrowRight'); await slider.press('ArrowRight');
  const setting = await page.evaluate(() => ({ volume: window.__brawl.store.value.volume, gain: window.__brawl.audio.studio.diagnostics.outputGain, saved: JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).volume }));
  assert.equal(setting.volume, .1); assert.equal(setting.saved, .1); assert.equal(setting.gain, expected(.1));
  await page.reload(); await page.waitForSelector('.native-home'); await page.waitForFunction(() => !!window.__brawl); await page.locator('[data-action=play]').click(); await page.waitForFunction(() => window.__brawl?.match?.time >= .6);
  const restored = await page.evaluate(() => ({ volume: window.__brawl.store.value.volume, gain: window.__brawl.audio.studio.diagnostics.outputGain }));
  assert.equal(restored.volume, .1); assert.equal(restored.gain, expected(.1));
  report.checks.push({ name: 'Real settings slider keyboard input saves the knob and source bus gain;reload and actual battle entry retain both', setting, restored });
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
  const disposed = await page.evaluate(async () => { const s = window.__brawl.audio.studio; s.dispose(); await new Promise(resolve => setTimeout(resolve, 30)); return s.diagnostics; });
  assert.equal(disposed.outputGain, null); assert.deepEqual(disposed.ready, []); assert.equal(disposed.state, 'closed');
  report.checks.push({ name: 'Mute stops every voice;pause/exit returns to lobby and disposal disconnects the common bus and closes its context', muted, disposed });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed'; console.log('PASS source SFX bus: allocation failure/retry,actual attack route,live settings,21 exact offline gains,mute/exit/disposal');
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); await page?.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); }
