import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? path.join(WEB_DIR, 'test-results/mapmaker-modifiers-loading');
const profileKey = 'brawlstars.dev.profile.v1';
const archiveKey = 'brawlstars.dev.mapmaker.v1';
const graphPath = '/assets/native/mapmaker_modifiers/ui.json';
const profile = {
  version: 1, name: 'Modifier loading', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 },
  wins: 0, played: 0, history: [], sound: false, music: false,
};
const viewports = [
  { id: 'desktop', width: 1280, height: 720, touch: false },
  { id: 'touch', width: 844, height: 390, touch: true },
];
const report = {
  status: 'running', url, graphPath,
  fixture: 'Synthetic local profile and saved source-template map; browser-visible pointer, touch, and keyboard actions only.',
  bundleChecks: [], cases: [], expectedSyntheticFailures: [], expectedAudioAborts: [],
  errors: { page: [], console: [], requests: [], http: [] },
  failureScreenshot: null,
  limits: [
    'Checks lazy graph loading, retry, dismissal, and late completion through visible UI only.',
    'Makes no gameplay-effect or native-runtime claim and does not use __brawl or application internals.',
    'Profile and saved map bytes are compared only around modifier loading interactions.',
  ],
};

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const contexts = [];
let activePage = null;
let activeContext = null;
let activeCase = null;
let expectedBundle = null;

function pathname(value) {
  try { return new URL(value).pathname; } catch { return value; }
}

function listenForDiagnostics(page, label, expect503 = false) {
  page.on('pageerror', error => report.errors.page.push({ label, message: error.stack ?? error.message }));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const location = pathname(message.location().url);
    if (expect503 && location === graphPath && /503/.test(message.text())) {
      report.expectedSyntheticFailures.push({ label, console: message.text(), path: graphPath });
    } else report.errors.console.push({ label, message: message.text(), path: location });
  });
  page.on('requestfailed', request => {
    const item = { label, path: pathname(request.url()), error: request.failure()?.errorText ?? 'unknown' };
    if (/^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.path) && item.error === 'net::ERR_ABORTED') {
      report.expectedAudioAborts.push(item);
    } else report.errors.requests.push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { label, path: pathname(response.url()), status: response.status() };
    if (expect503 && item.path === graphPath && item.status === 503) report.expectedSyntheticFailures.push(item);
    else report.errors.http.push(item);
  });
}

async function verifyCompiledBundle(page, label) {
  const entry = await page.locator('script[type="module"][src^="/assets/index-"]').first().getAttribute('src');
  assert.ok(entry, `${label}: compiled module entry is missing`);
  const served = await (await page.request.get(new URL(entry, url).href)).body();
  const servedSha256 = createHash('sha256').update(served).digest('hex');
  const distSha256 = createHash('sha256').update(await readFile(new URL(`../dist${entry}`, new URL("../../", import.meta.url)))).digest('hex');
  assert.equal(servedSha256, distSha256, `${label}: served JavaScript must match current dist`);
  if (expectedBundle) assert.deepEqual({ entry, servedSha256 }, expectedBundle, `${label}: compiled bundle changed between cases`);
  else expectedBundle = { entry, servedSha256 };
  report.bundleChecks.push({ label, entry, servedSha256, distSha256, matchesDist: true });
}

async function retainFailureScreenshot(page, label) {
  if (!page || page.isClosed() || report.failureScreenshot) return;
  report.failureScreenshot = `${label ?? 'loading'}-failure.png`;
  await page.screenshot({ path: path.join(output, report.failureScreenshot), fullPage: true }).catch(() => {});
}

function assertNoUnexpectedDiagnostics() {
  assert.deepEqual(report.errors.page, [], 'no page errors');
  assert.deepEqual(report.errors.console, [], 'no unexpected console errors');
  assert.deepEqual(report.errors.requests, [], 'no unexpected failed requests');
  assert.deepEqual(report.errors.http, [], 'no unexpected HTTP errors');
}

async function makePage(viewport, label, expect503 = false) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch, isMobile: viewport.touch,
  });
  contexts.push(context);
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: profileKey, value: profile });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const graphRequests = [];
  page.on('request', request => { if (pathname(request.url()) === graphPath) graphRequests.push(request.url()); });
  listenForDiagnostics(page, label, expect503);
  activePage = page; activeContext = context; activeCase = label;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible' });
  await verifyCompiledBundle(page, label);
  assert.equal(graphRequests.length, 0, `${label}: modifier graph must not load before opening Modifiers`);
  return { page, context, graphRequests };
}

async function activate(page, action, touch, root = page) {
  const control = root.locator(`[data-action="${action}"]`).last();
  await control.waitFor({ state: 'visible' });
  if (touch) await control.tap();
  else await control.click();
}

async function createEditor(page, touch, label) {
  await activate(page, 'menu', touch);
  await activate(page, 'mapmaker', touch);
  await page.locator('dialog.native-mapmaker[data-phase="list"]').waitFor({ state: 'visible' });
  await activate(page, 'mapmaker:new', touch);
  await page.locator('#mapmaker-name').fill(`Loading ${label}`.slice(0, 15));
  await activate(page, 'mapmaker:confirm', touch);
  await page.locator('dialog.native-mapmaker[data-phase="edit"]').waitFor({ state: 'visible' });
  await page.locator('canvas.mapmaker-canvas').waitFor({ state: 'visible' });
  await activate(page, 'mapmaker:save', touch);
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) ?? '{}').records?.length === 1, archiveKey);
  return {
    profileBefore: await page.evaluate(key => localStorage.getItem(key), profileKey),
    archiveBefore: await page.evaluate(key => localStorage.getItem(key), archiveKey),
  };
}

async function finishContext(context, page) {
  if (report.errors.page.length || report.errors.console.length || report.errors.requests.length || report.errors.http.length) {
    await retainFailureScreenshot(page, activeCase);
  }
  await context.close();
  if (activePage === page) { activePage = null; activeContext = null; activeCase = null; }
}

async function runRecovery(viewport) {
  const label = `${viewport.id}-503-retry`;
  const { page, context, graphRequests } = await makePage(viewport, label, true);
  try {
    const before = await createEditor(page, viewport.touch, label);
    await page.route(`**${graphPath}`, route => route.fulfill({
      status: 503,
      body: 'Injected local Map Maker modifiers graph failure',
      headers: { 'cache-control': 'no-store' },
    }), { times: 1 });

    await activate(page, 'mapmaker:modifiers', viewport.touch);
    const notice = page.locator('[data-mapmaker-notice]');
    await notice.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('[data-mapmaker-notice]')?.textContent.includes('COULD NOT LOAD'));
    assert.equal(graphRequests.length, 1, `${label}: opening Modifiers makes exactly one lazy graph request`);
    assert.equal(report.expectedSyntheticFailures.filter(item => item.label === label && item.status === 503).length, 1,
      `${label}: the injected graph 503 was observed`);
    assert.equal(await notice.locator('[data-action="mapmaker:modifiers"]').count(), 1, `${label}: retry is exposed in the notice`);
    await page.screenshot({ path: path.join(output, `${label}-notice.png`), fullPage: true });

    await activate(page, 'mapmaker:modifiers', viewport.touch, notice);
    const popup = page.locator('[data-mapmaker-modifiers]');
    await popup.waitFor({ state: 'visible' });
    assert.equal(graphRequests.length, 2, `${label}: retry makes one new graph request`);
    assert.equal(await popup.locator('[data-action^="mapmaker:modifier-toggle:"]').count(), 18,
      `${label}: successful retry renders the source modifier rows`);
    await page.screenshot({ path: path.join(output, `${label}-recovered.png`), fullPage: true });
    await activate(page, 'mapmaker:cancel-modifiers', viewport.touch, popup);
    await popup.waitFor({ state: 'detached' });
    assert.equal(await page.locator('dialog.native-mapmaker[data-phase="edit"]').count(), 1, `${label}: retry keeps the editor open`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), before.profileBefore, `${label}: profile bytes stay unchanged`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), archiveKey), before.archiveBefore, `${label}: archive bytes stay unchanged`);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    assertNoUnexpectedDiagnostics();
    report.cases.push({ label, viewport, lazyBeforeActivation: true, initialStatus: 503, retryStatus: 200, rows: 18, editorRetained: true, profileUnchanged: true, archiveUnchanged: true, status: 'passed' });
  } catch (error) {
    await retainFailureScreenshot(page, label);
    throw error;
  } finally { await finishContext(context, page); }
}

async function runHeldCompletion(viewport, dismissal) {
  const label = `${viewport.id}-held-${dismissal}`;
  const { page, context, graphRequests } = await makePage(viewport, label);
  let releaseRequest;
  try {
    const before = await createEditor(page, viewport.touch, label);
    let reached;
    const gate = new Promise(resolve => { releaseRequest = resolve; });
    const requestReached = new Promise(resolve => { reached = resolve; });
    await page.route(`**${graphPath}`, async route => {
      reached();
      await gate;
      await route.continue();
    }, { times: 1 });

    await activate(page, 'mapmaker:modifiers', viewport.touch);
    await page.locator('[data-mapmaker-notice]').waitFor({ state: 'visible' });
    await requestReached;
    assert.equal(graphRequests.length, 1, `${label}: expected one held lazy graph request`);
    assert.match(await page.locator('[data-mapmaker-notice]').innerText(), /LOADING/i, `${label}: pending graph displays a loading notice`);
    const lateResponse = page.waitForResponse(response => pathname(response.url()) === graphPath && response.status() === 200, { timeout: 30000 });

    if (dismissal === 'escape') {
      await page.keyboard.press('Escape');
    } else {
      const notice = page.locator('[data-mapmaker-notice]');
      const close = notice.locator('[data-action="mapmaker:cancel-notice"]');
      assert.equal(await close.count(), 1, `${label}: loading notice exposes its visible close action`);
      await activate(page, 'mapmaker:cancel-notice', viewport.touch, notice);
    }
    await page.locator('[data-mapmaker-notice]').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'mapmaker:modifiers', `${label}: dismissal restores focus to Modifiers`);
    await page.screenshot({ path: path.join(output, `${label}-dismissed.png`), fullPage: true });

    releaseRequest();
    const response = await lateResponse;
    assert.equal(response.status(), 200, `${label}: held graph completes successfully after dismissal`);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    await page.waitForTimeout(150);
    assert.equal(await page.locator('[data-mapmaker-notice]').count(), 0, `${label}: late completion does not reopen a popup or notice`);
    assert.equal(await page.locator('dialog.native-mapmaker[data-phase="edit"]').count(), 1, `${label}: late completion leaves the editor visible`);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'mapmaker:modifiers', `${label}: late completion leaves focus on Modifiers`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), before.profileBefore, `${label}: profile bytes stay unchanged`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), archiveKey), before.archiveBefore, `${label}: archive bytes stay unchanged`);

    await activate(page, 'mapmaker:modifiers', viewport.touch);
    const popup = page.locator('[data-mapmaker-modifiers]');
    await popup.waitFor({ state: 'visible' });
    assert.equal(graphRequests.length, 1, `${label}: reopened popup reuses the completed lazy graph`);
    assert.equal(await popup.locator('[data-action^="mapmaker:modifier-toggle:"]').count(), 18, `${label}: graph renders after a fresh UI retry`);
    await activate(page, 'mapmaker:cancel-modifiers', viewport.touch, popup);
    await popup.waitFor({ state: 'detached' });
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    assertNoUnexpectedDiagnostics();
    report.cases.push({ label, viewport, dismissal, heldRequest: true, lateStatus: 200, latePopupResurrected: false, reopenedFromCompletedGraph: true, profileUnchanged: true, archiveUnchanged: true, status: 'passed' });
  } catch (error) {
    await retainFailureScreenshot(page, label);
    throw error;
  } finally {
    try { releaseRequest?.(); } catch {}
    await finishContext(context, page);
  }
}

try {
  for (const viewport of viewports) {
    await runRecovery(viewport);
    await runHeldCompletion(viewport, 'close');
    await runHeldCompletion(viewport, 'escape');
  }
  assertNoUnexpectedDiagnostics();
  assert.equal(report.expectedSyntheticFailures.filter(item => item.status === 503).length, viewports.length,
    'exactly one injected modifier graph 503 per viewport');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  report.failedCase = activeCase;
  process.exitCode = 1;
  await retainFailureScreenshot(activePage, activeCase);
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser.close();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
