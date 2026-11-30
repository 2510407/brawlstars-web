import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {chromium} from '@playwright/test';

const OUTPUT = process.env.MODEL_STARTUP_OUTPUT ?? 'test-results/model-startup-parallel-baseline';
const STAGE = process.env.MODEL_STARTUP_STAGE ?? 'baseline';
const EXPECTED_BUNDLE = (process.env.MODEL_STARTUP_EXPECTED_BUNDLE ?? 'dc22410eb321208b6a13c94e375314f62d3bb9c435bacfa61d2026e8f07462d8').toLowerCase();
const APP_URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const FIXTURE_DELAY_MS = 250;
const TARGET_PATHS = [
  '/assets/animation-intervals.json',
  '/assets/faces/native-manifest.json',
  '/assets/materials/manifest.json',
  '/assets/materials/environment.json',
  '/assets/presentation-actors.json',
];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {
  schemaVersion: 1,
  status: 'running',
  stage: STAGE,
  url: APP_URL,
  viewport: {width: 1280, height: 720},
  fixture: {kind: 'synthetic network fixture', targetPaths: TARGET_PATHS, fixedDelayMs: FIXTURE_DELAY_MS, delayPoint: 'after route.fetch response-ready and before route.fulfill'},
  expectedBundleSha256: EXPECTED_BUNDLE,
  localEntry: null,
  servedEntry: null,
  manifestResponses: [],
  targetRequests: [],
  firstToLastTargetRequestSpreadMs: null,
  entireLobbyReadyMs: null,
  pageErrors: [],
  consoleErrors: [],
  failedRequests: [],
  httpErrors: [],
  unexpectedErrors: [],
  claims: {fps: 'not measured', android: 'not tested', startupSpeedup: 'no claim; timings are observations under the synthetic fixture'},
};

await mkdir(OUTPUT, {recursive: true});
const distHtml = await readFile(new URL('../../../dist/index.html', import.meta.url), 'utf8');
const entryMatch = distHtml.match(/<script[^>]+src="([^"]+\/index-[^"]+\.js)"/);
assert.ok(entryMatch, 'web/dist/index.html must reference a hashed JavaScript entry');
const entryPath = entryMatch[1];
const localEntryBytes = await readFile(new URL(`../dist${entryPath}`, new URL("../../", import.meta.url)));
report.localEntry = {path: entryPath, sha256: hash(localEntryBytes), bytes: localEntryBytes.length};

const requestRecords = [];
const recordsByRequest = new WeakMap();
const browser = await chromium.launch({headless: true});
let context;
let page;
const runStartedAt = performance.now();
try {
  context = await browser.newContext({viewport: report.viewport});
  page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  page.on('request', request => {
    const pathname = new globalThis.URL(request.url()).pathname;
    if (!TARGET_PATHS.includes(pathname)) return;
    const record = {path: pathname, url: request.url(), requestStartedMs: performance.now() - runStartedAt, responseReadyMs: null, responseReleasedMs: null, status: null, sha256: null, error: null};
    requestRecords.push(record);
    recordsByRequest.set(request, record);
  });
  page.on('requestfailed', request => {
    const failure = {url: request.url(), error: request.failure()?.errorText ?? 'unknown'};
    const expectedAudioAbort = failure.error === 'net::ERR_ABORTED' && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(new globalThis.URL(failure.url).pathname);
    (expectedAudioAbort ? report.failedRequests : report.unexpectedErrors).push({...failure, expected: expectedAudioAbort});
  });
  page.on('response', response => {
    if (response.status() >= 400) report.httpErrors.push({status: response.status(), url: response.url()});
  });

  await page.route('**/*', async route => {
    const request = route.request();
    const pathname = new globalThis.URL(request.url()).pathname;
    if (!TARGET_PATHS.includes(pathname)) return route.continue();
    const record = recordsByRequest.get(request);
    try {
      const response = await route.fetch();
      const body = await response.body();
      record.responseReadyMs = performance.now() - runStartedAt;
      record.status = response.status();
      record.sha256 = hash(body);
      report.manifestResponses.push({path: pathname, status: response.status(), sha256: record.sha256, bytes: body.length});
      await new Promise(resolve => setTimeout(resolve, FIXTURE_DELAY_MS));
      await route.fulfill({response, body});
      record.responseReleasedMs = performance.now() - runStartedAt;
    } catch (error) {
      record.error = error.message;
      report.unexpectedErrors.push({kind: 'target-route-error', path: pathname, error: error.message});
      await route.abort().catch(() => {});
    }
  });

  await page.goto(APP_URL, {waitUntil: 'domcontentloaded'});
  await page.waitForSelector('.native-home', {timeout: 60000});
  report.entireLobbyReadyMs = performance.now() - runStartedAt;
  report.targetRequests = requestRecords;

  assert.equal(report.localEntry.sha256, EXPECTED_BUNDLE, `local dist entry SHA-256 must match expected ${STAGE} bundle`);
  const servedEntryResponse = await page.evaluate(async path => {
    const response = await fetch(path, {cache: 'no-store'});
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {status: response.status, bytes: Array.from(bytes)};
  }, entryPath);
  const servedBytes = Buffer.from(servedEntryResponse.bytes);
  report.servedEntry = {path: entryPath, status: servedEntryResponse.status, sha256: hash(servedBytes), bytes: servedBytes.length};
  assert.equal(report.servedEntry.status, 200, 'served entry must be readable');
  assert.equal(report.servedEntry.sha256, EXPECTED_BUNDLE, `served entry SHA-256 must match expected ${STAGE} bundle`);
  assert.equal(report.servedEntry.sha256, report.localEntry.sha256, 'served and local entry bytes must match');

  assert.deepEqual(requestRecords.map(row => row.path).sort(), [...TARGET_PATHS].sort(), 'each target manifest must be requested exactly once');
  assert.ok(requestRecords.every(row => row.status === 200 && row.sha256 && row.responseReadyMs !== null && row.responseReleasedMs !== null), 'all target manifests must return successfully');
  const starts = requestRecords.map(row => row.requestStartedMs);
  report.firstToLastTargetRequestSpreadMs = Math.max(...starts) - Math.min(...starts);
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.httpErrors, []);
  assert.deepEqual(report.unexpectedErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.stack ?? error.message;
  report.targetRequests = requestRecords;
  if (page) await page.screenshot({path: `${OUTPUT}/failure.png`}).catch(() => {});
  throw error;
} finally {
  report.targetRequests = requestRecords;
  report.completedAt = new Date().toISOString();
  await writeFile(`${OUTPUT}/verification.json`, JSON.stringify(report, null, 2));
  await context?.close().catch(() => {});
  await browser.close();
  console.log(JSON.stringify({status: report.status, stage: STAGE, servedBundleSha256: report.servedEntry?.sha256 ?? null, targetRequestCount: requestRecords.length, firstToLastTargetRequestSpreadMs: report.firstToLastTargetRequestSpreadMs, entireLobbyReadyMs: report.entireLobbyReadyMs, unexpectedErrors: report.unexpectedErrors}));
}
