import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? path.join(WEB_DIR, 'test-results/main-ui-partition');
const profileKey = 'brawlstars.dev.profile.v1';
const infoPath = '/assets/brawler-info.json';
const infoSha256 = '3f5571b9ae5ed86df1de062d6727a88bb2a951b2a9b05aebc3848abbeca14b93';
const groups = {
  lobby: '/assets/native/main_ui_partition/lobby-core/ui.json',
  detail: '/assets/native/main_ui_partition/brawler-detail-route-ui/ui.json',
  settings: '/assets/native/main_ui_partition/settings-route-ui/ui.json',
  shop: '/assets/native/main_ui_partition/shop-route-ui/ui.json',
};
const forbiddenBootPaths = [
  '/assets/native/ui.json', groups.detail, groups.settings, groups.shop,
];
const viewports = [
  { id: 'desktop1280x720', width: 1280, height: 720, touch: false },
  { id: 'touch844x390', width: 844, height: 390, touch: true },
];
const profile = {
  version: 1, name: 'Main UI partition regression', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal',
  trophies: { shelly: 23 }, wins: 4, played: 6, sound: false, music: false,
  volume: 0.35, soundVolume: 0, musicVolume: 0, history: [], favorite: 'shelly',
};
const report = {
  schemaVersion: 1, status: 'running', url, groups, forbiddenBootPaths,
  bundleChecks: [], cases: [], expectedSyntheticFailures: [], expectedSyntheticConsole: [], expectedAudioAborts: [],
  errors: { page: [], console: [], requests: [], http: [] }, failureScreenshot: null,
  limits: [
    'Browser UI only: interactions use visible controls; no app-private globals or internal callbacks are inspected.',
    'Bundle identity is checked by SHA-256 equality between the served compiled entry and the current web/dist entry; the digest is recorded per page.',
    'PerformanceResourceTiming values are observations only; no latency, FPS, native-runtime, or audio-output claim is made.',
    'The Settings 503 recovery is a user close followed by reopening Settings because the current error notice has no RETRY action.',
  ],
};

await mkdir(output, { recursive: true });
await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');

let browser;
let activePage = null;
let activeLabel = null;
const contexts = [];
let expectedEntry = null;

function pathname(value) {
  try { return new URL(value).pathname; } catch { return value; }
}

function diagnostics(page, label) {
  page.on('pageerror', error => report.errors.page.push({ label, message: error.stack ?? error.message }));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const item = { label, message: message.text(), path: pathname(message.location().url) };
    if (item.path === groups.settings && /503/.test(item.message)) report.expectedSyntheticConsole.push(item);
    else report.errors.console.push(item);
  });
  page.on('requestfailed', request => {
    const item = { label, path: pathname(request.url()), error: request.failure()?.errorText ?? 'unknown' };
    if (/^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.path) && item.error === 'net::ERR_ABORTED') report.expectedAudioAborts.push(item);
    else report.errors.requests.push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { label, path: pathname(response.url()), status: response.status() };
    if (item.path === groups.settings && item.status === 503) report.expectedSyntheticFailures.push(item);
    else report.errors.http.push(item);
  });
}

async function verifyCompiledBundle(page, label) {
  const entry = await page.locator('script[type="module"][src^="/assets/index-"]').first().getAttribute('src');
  assert.ok(entry, `${label}: compiled module entry is present`);
  const served = await page.request.get(new URL(entry, url).href);
  assert.equal(served.status(), 200, `${label}: compiled bundle is served`);
  const servedSha256 = createHash('sha256').update(await served.body()).digest('hex');
  const distSha256 = createHash('sha256').update(await readFile(new URL(`../dist${entry}`, new URL("../../", import.meta.url)))).digest('hex');
  assert.equal(servedSha256, distSha256, `${label}: served compiled bundle matches web/dist`);
  const identity = { entry, servedSha256, distSha256, matchesDist: true };
  if (expectedEntry) assert.deepEqual(identity, expectedEntry, `${label}: compiled entry is unchanged between viewports`);
  else expectedEntry = identity;
  report.bundleChecks.push({ label, ...identity });
}

function assertCleanDiagnostics() {
  assert.deepEqual(report.errors.page, [], 'no uncaught page errors');
  assert.deepEqual(report.errors.console, [], 'no unexpected console errors');
  assert.deepEqual(report.errors.requests, [], 'no unexpected failed requests');
  assert.deepEqual(report.errors.http, [], 'no unexpected HTTP errors');
}

async function makePage(viewport, label) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height }, hasTouch: viewport.touch, isMobile: viewport.touch,
  });
  contexts.push(context);
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: profileKey, value: profile });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const requests = [];
  page.on('request', request => requests.push(pathname(request.url())));
  diagnostics(page, label);
  activePage = page;
  activeLabel = label;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible' });
  await verifyCompiledBundle(page, label);
  assert.ok(requests.includes(groups.lobby), `${label}: boot requested lobby-core`);
  assert.deepEqual(requests.filter(requestPath => forbiddenBootPaths.includes(requestPath)), [], `${label}: boot deferred non-lobby graphs`);
  return { context, page, requests, viewport };
}

async function activate(locator, touch) {
  await locator.waitFor({ state: 'visible' });
  if (touch) await locator.tap(); else await locator.click();
}

async function visibleScene(page, selector, label) {
  const surface = page.locator(selector).last();
  await surface.waitFor({ state: 'visible' });
  const scene = surface.locator('svg.native-scene').first();
  await scene.waitFor({ state: 'visible' });
  assert.ok(await scene.isVisible(), `${label}: rendered NativeUI SVG is visible`);
  return surface;
}

async function openSettings(page, touch) {
  if (!(await page.locator('.native-nav-menu').isVisible().catch(() => false))) {
    await activate(page.locator('.native-home [data-action="menu"]').first(), touch);
    await page.locator('.native-nav-menu').waitFor({ state: 'visible' });
  }
  await activate(page.locator('.native-nav-menu [data-action="settings"]').first(), touch);
}

async function returnToHome(page) {
  await page.keyboard.press('Escape');
  await page.locator('.native-home').waitFor({ state: 'visible' });
}

async function resourceTiming(page) {
  return page.evaluate(paths => performance.getEntriesByType('resource')
    .filter(entry => paths.includes(new URL(entry.name).pathname))
    .map(entry => ({
      path: new URL(entry.name).pathname,
      durationMs: entry.duration,
      transferSize: entry.transferSize,
      encodedBodySize: entry.encodedBodySize,
      decodedBodySize: entry.decodedBodySize,
    })), Object.values(groups));
}

async function readProfile(page) {
  return page.evaluate(key => localStorage.getItem(key), profileKey);
}

async function recordCase(page, label, viewport, fields) {
  report.cases.push({ label, viewport, ...fields, mainUiResourceTiming: await resourceTiming(page), status: 'passed' });
}

async function runVisibleRoutes(viewport) {
  const label = `${viewport.id}-routes-and-settings-retry`;
  const { page, requests } = await makePage(viewport, label);
  const profileAtBoot = await readProfile(page);
  try {
    await page.route(`**${groups.settings}`, route => route.fulfill({
      status: 503, contentType: 'text/plain', body: 'Synthetic settings graph outage',
      headers: { 'cache-control': 'no-store' },
    }), { times: 1 });
    const failedSettings = page.waitForResponse(response => pathname(response.url()) === groups.settings && response.status() === 503);
    await openSettings(page, viewport.touch);
    await failedSettings;
    const notice = page.locator('.native-notice');
    await notice.waitFor({ state: 'visible' });
    assert.equal(await page.locator('.native-settings').count(), 0, `${label}: no partial Settings view after 503`);
    await activate(notice.locator('[data-action="close"]').first(), viewport.touch);
    await notice.waitFor({ state: 'detached' });

    await openSettings(page, viewport.touch);
    const settings = await visibleScene(page, '.native-settings', label);
    assert.equal(requests.filter(path => path === groups.settings).length, 2, `${label}: Settings graph retried once after user reopens route`);
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
    await page.locator('.native-home').waitFor({ state: 'visible' });

    await activate(page.locator('.native-home [data-action="shop"]').first(), viewport.touch);
    const shop = await visibleScene(page, '.native-shop', label);
    assert.equal(requests.filter(path => path === groups.shop).length, 1, `${label}: Shop graph loads on opening Shop`);
    await page.keyboard.press('Escape');
    await shop.waitFor({ state: 'detached' });
    await page.locator('.native-home').waitFor({ state: 'visible' });

    await activate(page.locator('.native-home [data-action="brawlers"]').first(), viewport.touch);
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    await page.locator('.native-collection #brawler-search').fill('shelly');
    const card = page.locator('.native-collection .native-brawler-card[data-value="shelly"]');
    const infoResponsePromise = page.waitForResponse(response => pathname(response.url()) === infoPath && response.status() === 200);
    await activate(card, viewport.touch);
    const detail = await visibleScene(page, '.native-brawler-detail', label);
    const infoResponse = await infoResponsePromise;
    assert.equal(requests.filter(path => path === groups.detail).length, 1, `${label}: detail graph loads on opening Brawler detail`);
    assert.equal(requests.filter(path => path === infoPath).length, 1, `${label}: brawler information catalogue loads on opening detail`);
    assert.equal(createHash('sha256').update(await infoResponse.body()).digest('hex'), infoSha256, `${label}: published info catalogue matches pinned SHA-256`);
    assert.ok(await detail.locator('[data-native-path$="/stat_health/txt"]').isVisible(), `${label}: detail content is rendered`);
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'detached' });
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.locator('.native-home').waitFor({ state: 'visible' });
    assert.equal(await readProfile(page), profileAtBoot, `${label}: route visits and failed/retried Settings preserve the profile`);
    assertCleanDiagnostics();
    await recordCase(page, label, viewport, {
      bootDeferred: true, settings503AndUserRetry: true, settingsRenderedAndReturned: true,
      shopRenderedAndReturned: true, brawlerDetailAndCatalogueLoaded: true, detailReturnedToCollection: true,
    });
  } catch (error) {
    if (!report.failureScreenshot && !page.isClosed()) {
      report.failureScreenshot = `${label}-failure.png`;
      await page.screenshot({ path: path.join(output, report.failureScreenshot), fullPage: true }).catch(() => {});
    }
    throw error;
  }
}

async function runSettingsCancellation(viewport) {
  const label = `${viewport.id}-settings-cancel-held-response`;
  const { page, requests } = await makePage(viewport, label);
  const profileAtBoot = await readProfile(page);
  let release;
  try {
    let reached;
    const gate = new Promise(resolve => { release = resolve; });
    const requestReached = new Promise(resolve => { reached = resolve; });
    await page.route(`**${groups.settings}`, async route => {
      reached();
      await gate;
      await route.continue();
    }, { times: 1 });
    await openSettings(page, viewport.touch);
    await page.locator('.asset-loading [data-action="cancel-load"]').waitFor({ state: 'visible' });
    await requestReached;
    assert.equal(requests.filter(path => path === groups.settings).length, 1, `${label}: one Settings graph request is held`);
    await activate(page.locator('.asset-loading [data-action="cancel-load"]'), viewport.touch);
    await page.locator('.asset-loading').waitFor({ state: 'detached' });
    await page.locator('.native-nav-menu').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.native-settings').count(), 0, `${label}: cancel keeps Settings closed`);

    const lateResponse = page.waitForResponse(response => pathname(response.url()) === groups.settings && response.status() === 200);
    release();
    await lateResponse;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('.native-settings').count(), 0, `${label}: late completion does not reopen Settings`);
    assert.equal(await page.locator('.native-nav-menu').count(), 1, `${label}: navigation remains available after late completion`);
    await page.keyboard.press('Escape');
    await page.locator('.native-home').waitFor({ state: 'visible' });
    assert.equal(await readProfile(page), profileAtBoot, `${label}: canceled Settings preserves the profile`);
    assertCleanDiagnostics();
    await recordCase(page, label, viewport, { heldSettingsResponse: true, canceledBeforeCompletion: true, lateResponseStatus: 200, settingsDidNotReappear: true });
  } catch (error) {
    if (!report.failureScreenshot && !page.isClosed()) {
      report.failureScreenshot = `${label}-failure.png`;
      await page.screenshot({ path: path.join(output, report.failureScreenshot), fullPage: true }).catch(() => {});
    }
    throw error;
  } finally {
    try { release?.(); } catch {}
  }
}

try {
  browser = await chromium.launch({ headless: true });
  for (const viewport of viewports) {
    await runVisibleRoutes(viewport);
    await runSettingsCancellation(viewport);
  }
  assertCleanDiagnostics();
  assert.equal(report.expectedSyntheticFailures.length, viewports.length, 'one Settings 503 per viewport');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  report.failedCase = activeLabel;
  process.exitCode = 1;
  if (!report.failureScreenshot && activePage && !activePage.isClosed()) {
    report.failureScreenshot = `${activeLabel ?? 'main-ui-partition'}-failure.png`;
    await activePage.screenshot({ path: path.join(output, report.failureScreenshot), fullPage: true }).catch(() => {});
  }
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  if (browser) await browser.close();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
