import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/studio-pan', timeout: 120000, attackFrames: 32868 };
const native = JSON.parse(await readFile('../research/native/studio-pan/native-fixtures.json', 'utf8'));
const report = { status: 'running', checks: [], errors: [], failures: [], scope: 'Real8-Bit attack and pause;default-attribute native Pan matrices through actual WebAudio graphs. Full PCM renders use original validated buffers at unit pitch/gain and are isolated panner fixtures,not native full mixer/resampler execution. Wider listener updates remain open.' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript(() => {
    localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: '8bit', mode: 'GemGrab', name: 'Source Pan' }));
    window.__panNodes = []; window.__panEdges = new Map(); window.__panDisconnects = new Map(); window.__panStarts = [];
    for (const name of ['createBufferSource', 'createGain', 'createChannelSplitter', 'createChannelMerger']) {
      const original = BaseAudioContext.prototype[name];
      BaseAudioContext.prototype[name] = function (...args) { const node = original.apply(this, args); window.__panNodes.push(node); return node; };
    }
    const connect = AudioNode.prototype.connect, disconnect = AudioNode.prototype.disconnect, start = AudioBufferSourceNode.prototype.start;
    AudioNode.prototype.connect = function (target, ...args) { const edges = window.__panEdges.get(this) ?? []; edges.push({ target, args }); window.__panEdges.set(this, edges); return connect.call(this, target, ...args); };
    AudioNode.prototype.disconnect = function (...args) { window.__panDisconnects.set(this, (window.__panDisconnects.get(this) ?? 0) + 1); if (args.length === 0) window.__panEdges.set(this, []); return disconnect.apply(this, args); };
    AudioBufferSourceNode.prototype.start = function (...args) { window.__panStarts.push(this.buffer?.length); return start.apply(this, args); };
  });
  page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message)); page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); await page.locator('[data-action=play]').click();
  await page.waitForFunction(() => window.__brawl?.match?.time >= .6);
  const before = await page.evaluate(() => window.__brawl.match.events.filter(event => event.type === 'shot' && event.visual?.entityId === 0).length);
  await page.mouse.click(800, 280, { delay: 0 }); await page.waitForFunction(frames => window.__panStarts.includes(frames) && window.__brawl.audio.studio.voices.size > 0, CONFIG.attackFrames);
  const actual = await page.evaluate(() => {
    const { match, audio } = window.__brawl, voices = [...audio.studio.voices]; window.__actualPanGraphs = voices.map(voice => voice.pan);
    return { shots: match.events.filter(event => event.type === 'shot' && event.visual?.entityId === 0).length, voices: voices.map(voice => ({ guid: voice.guid, channels: voice.source.buffer.numberOfChannels, nodes: voice.pan.nodes.length, routed: window.__panEdges.get(voice.gain).some(edge => edge.target === voice.pan.input) && window.__panEdges.get(voice.pan.output).some(edge => edge.target === audio.studio.output) })), diagnostics: audio.studio.diagnostics };
  });
  assert.ok(actual.shots > before); assert.ok(actual.voices.some(voice => voice.channels === 1 && voice.nodes === 4)); assert.ok(actual.voices.every(voice => voice.routed));
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]');
  const paused = await page.evaluate(() => ({ diagnostics: window.__brawl.audio.studio.diagnostics, disposed: window.__actualPanGraphs.every(graph => graph.disposed && graph.nodes.every(node => window.__panDisconnects.get(node) === 1 && window.__panEdges.get(node).length === 0)) }));
  assert.equal(paused.disposed, true); assert.equal(paused.diagnostics.panNodes, 0);
  report.checks.push({ name: 'Actual weapon input routes validated mono PCM through the source Pan graph;pause disconnects every graph node once', actual, paused });
  const rendered = await page.evaluate(async fixtures => {
    const { createStudioPan } = await import('/src/platform/audio/studio-pan.ts'), results = [];
    const f = Math.fround;
    for (const fixture of fixtures) {
      const buffer = window.__brawl.audio.studio.buffers.get(fixture.guid), context = new OfflineAudioContext(2, buffer.length + 128, buffer.sampleRate);
      const source = context.createBufferSource(), graph = createStudioPan(context, fixture.guid, buffer.numberOfChannels);
      source.buffer = buffer; source.connect(graph.input); graph.output.connect(context.destination); source.start();
      const output = await context.startRendering(), maxima = [];
      for (let row = 0; row < 2; row++) {
        let error = 0, tailPeak = 0; const channel = output.getChannelData(row);
        for (let frame = 0; frame < buffer.length; frame++) {
          let expected = 0; for (let column = 0; column < buffer.numberOfChannels; column++) expected = f(expected + f(buffer.getChannelData(column)[frame] * fixture.matrix[row][column]));
          error = Math.max(error, Math.abs(channel[frame] - expected));
        }
        for (let frame = buffer.length; frame < channel.length; frame++) tailPeak = Math.max(tailPeak, Math.abs(channel[frame]));
        maxima.push({ maximumPcmError: error, tailPeak });
      }
      graph.dispose(); graph.dispose(); source.disconnect();
      results.push({ guid: fixture.guid, inputChannels: buffer.numberOfChannels, outputChannels: output.numberOfChannels, sourceFrames: buffer.length, maxima, disposedOnce: graph.nodes.every(node => window.__panDisconnects.get(node) === 1) });
    }
    return results;
  }, native.cases);
  assert.equal(rendered.length, 3); assert.ok(rendered.every(row => row.outputChannels === 2 && row.disposedOnce && row.maxima.every(channel => channel.maximumPcmError === 0 && channel.tailPeak === 0)));
  report.checks.push({ name: 'All three complete source PCM buffers at unit pitch/gain render the native default matrix coefficients with exact float32 per-node sums and a silent tail;not native full mixer PCM', rendered });
  const invalid = await page.evaluate(async () => {
    const { createStudioPan } = await import('/src/platform/audio/studio-pan.ts'), s = window.__brawl.audio.studio, count = window.__panNodes.length;
    const guid = [...s.buffers].find(([, buffer]) => buffer.numberOfChannels === 1)[0]; let error = '';
    try { createStudioPan(s.context, guid, 2); } catch (failure) { error = String(failure); }
    return { error, allocations: window.__panNodes.length - count };
  });
  assert.match(invalid.error, /Invalid Studio Pan snapshot/); assert.equal(invalid.allocations, 0);
  report.checks.push({ name: 'A changed channel binding rejects the whole graph before any allocation', invalid });
  await page.evaluate(() => { const { audio, renderer } = window.__brawl, s = audio.studio; s.clear(); s.resume(); window.__panPart = renderer.effectGraphics.requiredStudioSounds.find(part => part.soundEvent.startsWith('{5422')); if (!s.play(window.__panPart)) throw new Error('Isolated source voice did not start'); });
  await page.waitForTimeout(350);
  const allocation = await page.evaluate(() => {
    const s = window.__brawl.audio.studio, before = [...s.voices], rng = [...s.randomState], serial = s.serial, first = window.__panNodes.length, original = s.context.createGain; let calls = 0, error = '';
    s.context.createGain = function (...args) { if (++calls === 3) throw new Error('Induced partial Pan allocation failure'); return original.apply(this, args); };
    try { s.play(window.__panPart); } catch (failure) { error = String(failure); } finally { s.context.createGain = original; }
    const allocated = window.__panNodes.slice(first), unchanged = [...s.voices].length === before.length && before.every(voice => s.voices.has(voice) && !voice.pan.disposed) && serial === s.serial && JSON.stringify(rng) === JSON.stringify(s.randomState);
    const released = allocated.every(node => window.__panDisconnects.get(node) === 1 && (window.__panEdges.get(node)?.length ?? 0) === 0), diagnostics = s.diagnostics, recovered = s.play(window.__panPart);
    s.clear(); const cleaned = s.diagnostics; return { error, calls, allocated: allocated.length, unchanged, released, recovered, diagnostics, cleaned };
  });
  assert.match(allocation.error, /Induced partial Pan allocation failure/); assert.equal(allocation.calls, 3); assert.ok(allocation.allocated >= 5); assert.equal(allocation.unchanged, true); assert.equal(allocation.released, true); assert.equal(allocation.recovered, true); assert.equal(allocation.cleaned.panNodes, 0);
  report.checks.push({ name: 'Declared isolated partial graph allocation failure disconnects every new node,preserves old voices/RNG/serial and recovers', allocation });
  const disposal = await page.evaluate(async () => { const s = window.__brawl.audio.studio; s.dispose(); await new Promise(resolve => setTimeout(resolve, 30)); return s.diagnostics; });
  assert.equal(disposal.panNodes, 0); assert.equal(disposal.outputGain, null); assert.equal(disposal.state, 'closed');
  report.checks.push({ name: 'Disposal leaves no Pan nodes or output bus and closes the context', disposal });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed'; console.log('PASS native default Pan: actual input/pause,3 full PCM graphs,channel guard,partial allocation recovery,disposal');
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); await page?.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); }
