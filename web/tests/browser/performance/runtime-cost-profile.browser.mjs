import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const OUTPUT = path.resolve(WEB_DIR, process.env.RUNTIME_PROFILE_OUTPUT ?? 'test-results/runtime-cost-profile');
const APP_URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const VIEWPORT = { width: 1280, height: 720 };
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const PROFILE = {
  version: 1, name: 'Runtime CPU profile', selected: 'shelly', mode: 'GemGrab', arena: '',
  difficulty: 'Normal', trophies: {}, wins: 0, played: 0, sound: false, music: false,
  volume: 0.35, history: [],
};
const summary = {
  schemaVersion: 1,
  status: 'running',
  purpose: 'Chrome DevTools CPU sampling profiles for compiled desktop lobby startup, steady lobby, and collection interaction.',
  appUrl: APP_URL,
  viewport: VIEWPORT,
  method: {
    browser: 'Playwright Chromium headless; one fresh context and page; Profiler.start/stop per phase.',
    phases: ['cold-start', 'steady-lobby', 'collection-open', 'collection-horizontal-scroll'],
    collectionScroll: 'Mouse horizontal-wheel input over the visible collection scroll region; no app-internal probes or DOM mutations.',
    limitations: ['CPU profiles are sampled JavaScript stacks, not wall-clock attribution or a frame-rate benchmark.', 'Headless Chromium GPU/browser behavior may differ from a visible browser, other machines, and Android.', 'Native browser, GPU, raster, compositor, and operating-system work is not identified as application JavaScript by these profiles.'],
    claims: { androidFps: 'not measured', nativeOrGpuCpu: 'not attributed', devicePerformanceGeneralization: 'not established' },
  },
  environment: { platform: process.platform, architecture: process.arch, release: os.release(), cpu: os.cpus()[0]?.model ?? null, logicalCpuCount: os.cpus().length },
  browser: null,
  gpu: { available: false, source: 'CDP SystemInfo.getInfo', error: null },
  compiledEntry: null,
  phases: [],
  diagnostics: { pageErrors: [], consoleErrors: [], unexpectedRequestFailures: [], expectedAudioAborts: [], httpErrors: [] },
};

await mkdir(OUTPUT, { recursive: true });
const saveSummary = () => writeFile(path.join(OUTPUT, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
await saveSummary();

const browser = await chromium.launch({
  headless: true,
  ...(process.env.BRAWL_ANGLE ? {args:[`--use-angle=${process.env.BRAWL_ANGLE}`]} : {}),
  ...(process.env.BRAWL_BROWSER_CHANNEL ? { channel: process.env.BRAWL_BROWSER_CHANNEL } : {}),
});
let context;

function pagePath(value) {
  try { return new URL(value).pathname; } catch { return value; }
}

function summarizeProfile(profile) {
  const nodes = new Map(profile.nodes.map(node => [node.id, node]));
  const selfSamples = new Map();
  let sampleDurationUs = 0;
  for (let index = 0; index < profile.samples.length; index++) {
    const delta = profile.timeDeltas[index] ?? 0;
    sampleDurationUs += delta;
    const node = nodes.get(profile.samples[index]);
    if (!node) continue;
    const frame = node.callFrame;
    if (!frame.url || frame.url.startsWith('node:') || frame.url.startsWith('native ')) continue;
    const key = `${frame.url || '(no URL)'}|${frame.functionName || '(anonymous)'}|${frame.lineNumber ?? -1}:${frame.columnNumber ?? -1}`;
    const entry = selfSamples.get(key) ?? { url: frame.url || null, functionName: frame.functionName || '(anonymous)', lineNumber: frame.lineNumber ?? null, columnNumber: frame.columnNumber ?? null, selfSampledMs: 0, samples: 0 };
    entry.selfSampledMs += delta / 1000;
    entry.samples++;
    selfSamples.set(key, entry);
  }
  return {
    sampleCount: profile.samples.length,
    sampledDurationMs: sampleDurationUs / 1000,
    topJavaScriptSelfSamples: [...selfSamples.values()].sort((a, b) => b.selfSampledMs - a.selfSampledMs).slice(0, 30),
  };
}

async function profilePhase(page, name, action) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
  const startedAt = new Date().toISOString();
  const wallStart = performance.now();
  let actionError = null;
  try {
    await action();
  } catch (error) {
    actionError = error;
  } finally {
    const wallDurationMs = performance.now() - wallStart;
    const { profile } = await cdp.send('Profiler.stop');
    const file = `${name}${actionError ? '.partial' : ''}.cpuprofile`;
    await writeFile(path.join(OUTPUT, file), `${JSON.stringify(profile)}\n`);
    const dom = actionError ? null : await page.evaluate(() => ({
      elements: document.getElementsByTagName('*').length,
      svgElements: document.querySelectorAll('svg *').length,
      collectionCards: document.querySelectorAll('.source-collection').length,
      hydratedCards: document.querySelectorAll('.source-collection[data-card-hydrated="true"]').length,
    }));
    summary.phases.push({ name, status: actionError ? 'partial' : 'completed', startedAt, wallDurationMs, profileFile: file, dom, ...(actionError ? { error: actionError.stack ?? actionError.message } : {}), ...summarizeProfile(profile) });
    await saveSummary();
    await cdp.detach();
  }
  if (actionError) throw actionError;
}

try {
  summary.browser = { version: browser.version(), name: process.env.BRAWL_BROWSER_CHANNEL ?? 'Playwright Chromium', headless: true, angle:process.env.BRAWL_ANGLE ?? null };
  try {
    const session = await browser.newBrowserCDPSession();
    const info = await session.send('SystemInfo.getInfo');
    summary.gpu = { available: true, source: 'CDP SystemInfo.getInfo', devices: info.gpu?.devices ?? [], featureStatus: info.gpu?.featureStatus ?? null, auxAttributes: info.gpu?.auxAttributes ?? null };
    await session.detach();
  } catch (error) {
    summary.gpu.error = error.message;
  }

  context = await browser.newContext({ viewport: VIEWPORT, hasTouch: false });
  await context.addInitScript(({ key, value }) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {  }
  }, { key: PROFILE_KEY, value: PROFILE });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => summary.diagnostics.pageErrors.push(error.stack ?? error.message));
  page.on('console', message => {
    if (message.type() === 'error') summary.diagnostics.consoleErrors.push({ message: message.text(), path: pagePath(message.location().url) });
  });
  page.on('requestfailed', request => {
    const failure = { path: pagePath(request.url()), error: request.failure()?.errorText ?? 'unknown' };
    if (/^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(failure.path) && failure.error === 'net::ERR_ABORTED') summary.diagnostics.expectedAudioAborts.push(failure);
    else summary.diagnostics.unexpectedRequestFailures.push(failure);
  });
  page.on('response', response => {
    if (response.status() >= 400) summary.diagnostics.httpErrors.push({ path: pagePath(response.url()), status: response.status() });
  });

  await profilePhase(page, 'cold-start', async () => {
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('.native-home').waitFor({ state: 'visible' });
  });
    const entry = await assertCompiledEntry(page);
    assert.equal(entry.mode, 'compiled', 'Cold start must load a compiled entry, not a Vite dev server source entry');
    assert.equal(entry.matchesDist, true, 'Served compiled entry must match web/dist/index.html bytes');
    const bytes = await readFile(new URL('../../../dist/index.html', import.meta.url));
    summary.compiledEntry = { ...entry, distHtmlSha256: createHash('sha256').update(bytes).digest('hex') };
    summary.canvasRenderer = await page.locator('#game').evaluate(canvas => {
      const gl=canvas.getContext('webgl2');
      if(!gl)return {available:false};
      const debug=gl.getExtension('WEBGL_debug_renderer_info');
      return {available:true,version:gl.getParameter(gl.VERSION),
        unmaskedVendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):null,
        unmaskedRenderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null};
    });

  await profilePhase(page, 'steady-lobby', async () => {
    await new Promise(resolve => setTimeout(resolve, 3000));
  });

  await profilePhase(page, 'collection-open', async () => {
    await page.locator('.native-home [data-action="brawlers"]').click();
    await page.locator('.native-collection').waitFor({ state: 'visible' });
  });

  await profilePhase(page, 'collection-horizontal-scroll', async () => {
    const scroll = page.locator('.native-collection-scroll');
    await scroll.waitFor({ state: 'visible' });
    const before = await scroll.evaluate(element => element.scrollLeft);
    await scroll.hover();
    await page.mouse.wheel(240, 0);
    await new Promise(resolve => setTimeout(resolve, 600));
    const after = await scroll.evaluate(element => element.scrollLeft);
    assert.ok(after > before, 'Horizontal wheel actually advances the collection');
    summary.collectionScroll = { before, after };
  });

  assert.deepEqual(summary.diagnostics.pageErrors, [], 'no page errors');
  assert.deepEqual(summary.diagnostics.consoleErrors, [], 'no console errors');
  assert.deepEqual(summary.diagnostics.unexpectedRequestFailures, [], 'no unexpected failed requests');
  assert.deepEqual(summary.diagnostics.httpErrors, [], 'no HTTP errors');
  assert.equal(summary.phases.length, 4, 'all four CPU profile phases completed');
  summary.status = 'passed';
} catch (error) {
  summary.status = 'failed';
  summary.error = error.stack ?? error.message;
  process.exitCode = 1;
} finally {
  summary.completedAt = new Date().toISOString();
  await saveSummary();
  await context?.close().catch(() => {});
  await browser.close();
  console.log(JSON.stringify({ status: summary.status, phases: summary.phases.map(({ name, sampleCount }) => ({ name, sampleCount })), output: path.join(OUTPUT, 'summary.json'), error: summary.error ?? null }));
}
