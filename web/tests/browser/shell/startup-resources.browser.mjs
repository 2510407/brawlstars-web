import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {chromium} from '@playwright/test';
import {assertCompiledEntry} from '../../support/compiled-entry.mjs';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const APP_URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const OUTPUT = process.env.STARTUP_RESOURCES_OUTPUT ?? path.join(WEB_DIR, 'test-results/startup-resources-current');
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const PROFILE = {
  version: 1, name: 'Startup resource audit', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal',
  trophies: {}, wins: 0, played: 0, sound: false, music: false, volume: 0.35, history: [],
};
const VIEWPORTS = [
  {id: 'desktop-1280x720', width: 1280, height: 720, touch: false},
  {id: 'touch-844x390', width: 844, height: 390, touch: true},
];
const report = {
  schemaVersion: 1,
  status: 'running',
  purpose: 'Current compiled startup resource inventory from fresh local-profile browser contexts.',
  url: APP_URL,
  profile: PROFILE,
  policy: 'UI-only startup audit. No synthetic latency, app-internal probes, build, or server startup.',
  cases: [],
  hardware: {available: false, source: 'CDP SystemInfo.getInfo', error: null},
  diagnostics: {pageErrors: [], consoleErrors: [], unexpectedRequestFailures: [], expectedAudioAborts: [], httpErrors: []},
  claims: {startupSpeedup: 'not measured', androidFps: 'not measured', transferEqualsDecoded: false},
};

await mkdir(OUTPUT, {recursive: true});
await writeFile(path.join(OUTPUT, 'verification.json'), JSON.stringify(report, null, 2) + '\n');

const browser = await chromium.launch({headless: true,
  ...(process.env.BRAWL_BROWSER_CHANNEL ? {channel: process.env.BRAWL_BROWSER_CHANNEL} : {}),
  ...(process.env.BRAWL_ANGLE ? {args: [`--use-angle=${process.env.BRAWL_ANGLE}`]} : {}),
});
const contexts = [];
const canonicalUrl = value => { try { return new URL(value).href; } catch { return value; } };
const pathname = value => { try { return new URL(value).pathname; } catch { return value; } };

try {
  report.browserVersion = browser.version();
  try {
    const cdp = await browser.newBrowserCDPSession();
    const info = await cdp.send('SystemInfo.getInfo');
    report.hardware = {
      available: true,
      source: 'CDP SystemInfo.getInfo',
      devices: info.gpu?.devices ?? [],
      featureStatus: info.gpu?.featureStatus ?? null,
      auxAttributes: info.gpu?.auxAttributes ?? null,
    };
    await cdp.detach();
  } catch (error) {
    report.hardware.error = error.message;
  }

  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: {width: viewport.width, height: viewport.height},
      hasTouch: viewport.touch,
      isMobile: viewport.touch,
    });
    contexts.push(context);
    await context.addInitScript(({key, value}) => localStorage.setItem(key, JSON.stringify(value)), {key: PROFILE_KEY, value: PROFILE});
    await context.addInitScript(() => performance.setResourceTimingBufferSize(5000));
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const responseByUrl = new Map();
    const jsonResponses = [];
    page.on('pageerror', error => report.diagnostics.pageErrors.push({viewport: viewport.id, message: error.stack ?? error.message}));
    page.on('console', message => {
      if (message.type() === 'error') report.diagnostics.consoleErrors.push({viewport: viewport.id, message: message.text(), path: pathname(message.location().url)});
    });
    page.on('requestfailed', request => {
      const failure = {viewport: viewport.id, path: pathname(request.url()), url: request.url(), error: request.failure()?.errorText ?? 'unknown'};
      if (/^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(failure.path) && failure.error === 'net::ERR_ABORTED') {
        report.diagnostics.expectedAudioAborts.push(failure);
      } else report.diagnostics.unexpectedRequestFailures.push(failure);
    });
    page.on('response', response => {
      const headers = response.headers();
      const item = {url: response.url(), status: response.status(), headers};
      responseByUrl.set(canonicalUrl(response.url()), item);
      if (response.status() >= 400) report.diagnostics.httpErrors.push({viewport: viewport.id, path: pathname(response.url()), status: response.status()});
      if (/json/i.test(headers['content-type'] ?? '') || /\.json(?:$|\?)/i.test(response.url())) {
        const json = {path: pathname(response.url()), url: response.url(), status: response.status(), contentType: headers['content-type'] ?? null,
          contentLengthHeaderBytes: Number.isFinite(Number(headers['content-length'])) ? Number(headers['content-length']) : null,
          bodyBytes: null, bodySizeSource: 'resourceTiming.decodedBodySize'};
        jsonResponses.push(json);
      }
    });

    const navigationStarted = performance.now();
    await page.goto(APP_URL, {waitUntil: 'domcontentloaded'});
    await page.locator('.native-home').waitFor({state: 'visible'});
    const lobbyReadyMs = performance.now() - navigationStarted;
    const compiledEntry = await assertCompiledEntry(page);
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => ({
      name: entry.name,
      status: Number.isFinite(entry.responseStatus) ? entry.responseStatus : null,
      initiatorType: entry.initiatorType,
      encodedBodySize: entry.encodedBodySize,
      decodedBodySize: entry.decodedBodySize,
      transferSize: entry.transferSize,
      durationMs: entry.duration,
    })));
    for (const resource of resources) {
      const response = responseByUrl.get(canonicalUrl(resource.name));
      if (response) resource.status = response.status;
    }
    for (const json of jsonResponses) {
      const resource = resources.find(item => canonicalUrl(item.name) === canonicalUrl(json.url));
      if (resource && resource.decodedBodySize > 0) json.bodyBytes = resource.decodedBodySize;
    }
    const cssViewport = await page.evaluate(() => ({width: innerWidth, height: innerHeight, devicePixelRatio}));
    const webgl = await page.evaluate(() => {
      const canvas = document.querySelector('#game');
      const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
      if (!gl) return null;
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      };
    });

    report.cases.push({
      viewport: {id: viewport.id, width: viewport.width, height: viewport.height, hasTouch: viewport.touch},
      cssViewport,
      lobbyReadyMs,
      compiledEntry,
      webgl,
      resources,
      jsonResponses,
    });
    await context.close();
  }

  assert.deepEqual(report.diagnostics.pageErrors, [], 'no page errors');
  assert.deepEqual(report.diagnostics.consoleErrors, [], 'no console errors');
  assert.deepEqual(report.diagnostics.unexpectedRequestFailures, [], 'no unexpected failed requests');
  assert.deepEqual(report.diagnostics.httpErrors, [], 'no HTTP errors');
  assert.ok(report.cases.every(item => item.compiledEntry.mode === 'compiled' && item.compiledEntry.matchesDist), 'each page must serve the compiled dist entry');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.stack ?? error.message;
  throw error;
} finally {
  report.completedAt = new Date().toISOString();
  await writeFile(path.join(OUTPUT, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  for (const context of contexts) await context.close().catch(() => {});
  await browser.close();
  console.log(JSON.stringify({status: report.status, cases: report.cases.length, resources: report.cases.map(item => item.resources.length), output: path.join(OUTPUT, 'verification.json')}));
}
