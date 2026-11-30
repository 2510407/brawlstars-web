import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? path.join(WEB_DIR, 'test-results/brawler-information-lazy');
const profileKey = 'brawlstars.dev.profile.v1';
const informationPath = '/assets/brawler-info.json';
const informationSha256 = '3f5571b9ae5ed86df1de062d6727a88bb2a951b2a9b05aebc3848abbeca14b93';
const detailGraphPath = '/assets/native/brawler_info/ui.json';
const audit = JSON.parse(await readFile(new URL('../../../../research/native/brawler-info-value-audit.json', import.meta.url), 'utf8'));
const shelly = audit.items.find(item => item.id === 'shelly');
assert.ok(shelly, 'Source audit fixture must contain Shelly');

const profile = {
  version: 1, name: 'Brawler info loading', selected: 'colt', mode: 'GemGrab', arena: '', difficulty: 'Normal',
  trophies: { colt: 23, shelly: 10 }, wins: 0, played: 0, sound: false, music: false, volume: 0.35,
  soundVolume: 0, musicVolume: 0, history: [], favorite: 'colt',
  statistics: { highestTrophies: 23, wins3v3: 0, winsShowdown: 0 },
};
const viewports = [
  { id: 'desktop', width: 1280, height: 720, touch: false },
  { id: 'touch', width: 844, height: 390, touch: true },
];
const report = {
  schemaVersion: 1, status: 'running', url, informationPath, informationSha256, detailGraphPath,
  sourceAudit: 'research/native/brawler-info-value-audit.json#items[shelly]',
  interactionPolicy: 'Compiled UI only; visible mouse/touch/keyboard actions and persisted profile fields. No app internals or forced callbacks.',
  bundleChecks: [], cases: [], expectedSyntheticFailures: [], expectedAudioAborts: [],
  errors: { page: [], console: [], requests: [], http: [] }, failureScreenshot: null,
  limits: [
    'Profile Favorite selection is checked as a separate selection-only UI route; the collection card itself opens detail first.',
    'select-current is checked only after details are loaded; this makes no cold select=true route claim.',
    'Values are compared against the representative Shelly source audit fixture; no native Android execution or gameplay claim.',
  ],
};

await mkdir(output, { recursive: true });
await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');

let browser = null;
const contexts = [];
let activePage = null;
let activeContext = null;
let activeCase = null;
let expectedBundle = null;

function pathname(value) {
  try { return new URL(value).pathname; } catch { return value; }
}

function listenForDiagnostics(page, label, expectInformation503 = false) {
  page.on('pageerror', error => report.errors.page.push({ label, message: error.stack ?? error.message }));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const requestPath = pathname(message.location().url);
    if (expectInformation503 && requestPath === informationPath && /503/.test(message.text())) {
      report.expectedSyntheticFailures.push({ label, console: message.text(), path: informationPath });
    } else report.errors.console.push({ label, message: message.text(), path: requestPath });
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
    if (expectInformation503 && item.path === informationPath && item.status === 503) report.expectedSyntheticFailures.push(item);
    else report.errors.http.push(item);
  });
}

async function verifyCompiledBundle(page, label) {
  const entry = await page.locator('script[type="module"][src^="/assets/index-"]').first().getAttribute('src');
  assert.ok(entry, `${label}: compiled module entry is missing`);
  const servedBytes = await (await page.request.get(new URL(entry, url).href)).body();
  const servedSha256 = createHash('sha256').update(servedBytes).digest('hex');
  const distSha256 = createHash('sha256').update(await readFile(new URL(`../dist${entry}`, new URL("../../", import.meta.url)))).digest('hex');
  assert.equal(servedSha256, distSha256, `${label}: served bundle must match current dist`);
  if (expectedBundle) assert.deepEqual({ entry, servedSha256 }, expectedBundle, `${label}: bundle changed between cases`);
  else expectedBundle = { entry, servedSha256 };
  report.bundleChecks.push({ label, entry, servedSha256, distSha256, matchesDist: true });
}

function assertCleanDiagnostics() {
  assert.deepEqual(report.errors.page, [], 'no page errors');
  assert.deepEqual(report.errors.console, [], 'no unexpected console errors');
  assert.deepEqual(report.errors.requests, [], 'no unexpected failed requests');
  assert.deepEqual(report.errors.http, [], 'no unexpected HTTP errors');
}

async function retainFailureScreenshot(page, label) {
  if (!page || page.isClosed() || report.failureScreenshot) return;
  report.failureScreenshot = `${label ?? 'brawler-information'}-failure.png`;
  await page.screenshot({ path: path.join(output, report.failureScreenshot), fullPage: true }).catch(() => {});
}

async function makePage(viewport, label, expectInformation503 = false) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch, isMobile: viewport.touch,
  });
  contexts.push(context);
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: profileKey, value: profile });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const traffic = { information: [], detailGraph: [] };
  page.on('request', request => {
    const requestPath = pathname(request.url());
    if (requestPath === informationPath) traffic.information.push(request.url());
    if (requestPath === detailGraphPath) traffic.detailGraph.push(request.url());
  });
  listenForDiagnostics(page, label, expectInformation503);
  activePage = page; activeContext = context; activeCase = label;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible' });
  await verifyCompiledBundle(page, label);
  assert.deepEqual(traffic, { information: [], detailGraph: [] }, `${label}: boot must not request brawler details`);
  return { context, page, traffic };
}

async function activate(locator, touch) {
  await locator.waitFor({ state: 'visible' });
  if (touch) await locator.tap();
  else await locator.click();
}

async function openCollection(page, touch, label) {
  const homeButton = page.locator('.native-home [data-action="brawlers"]').first();
  await activate(homeButton, touch);
  await page.locator('.native-collection').waitFor({ state: 'visible' });
  const search = page.locator('.native-collection #brawler-search');
  await search.fill('shelly');
  const card = page.locator('.native-collection .native-brawler-card[data-value="shelly"]');
  await card.waitFor({ state: 'visible' });
  assert.equal(await card.getAttribute('data-action'), 'inspect-brawler', `${label}: collection card opens detail`);
  return card;
}

async function readProfile(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), profileKey);
}

function plainDescription(value) {
  return (value ?? '').replace(/<\/?c[^>]*>/gi, '').replace(/\s+/g, '');
}

async function text(locator) {
  await locator.waitFor({ state: 'attached' });
  return (await locator.textContent() ?? '').trim();
}

async function assertShellyDetail(page, label, touch) {
  const detail = page.locator('.native-brawler-detail');
  await detail.waitFor({ state: 'visible' });
  assert.equal(await detail.getAttribute('data-brawler'), 'shelly', `${label}: detail is Shelly`);
  assert.equal(await text(detail.locator('[data-native-path$="/stat_health/txt"]')), shelly.health, `${label}: summary health`);
  assert.equal(await text(detail.locator('[data-native-path$="/stat_attack/attack_txt"]')), shelly.attack, `${label}: summary attack`);
  assert.equal(await text(detail.locator('[data-native-path$="/stat_super/super_txt"]')), shelly.superName, `${label}: summary Super`);

  await activate(detail.locator('[data-action="brawler-stats"]').first(), touch);
  const info = page.locator('.native-brawler-info');
  await info.waitFor({ state: 'visible' });
  assert.equal(await text(info.locator('[data-native-path="hero_stat_details/title_txt"]')), 'SHELLY', `${label}: popup title`);
  assert.equal(await text(info.locator('[data-native-path="hero_stat_details/stat_health/txt"]')), shelly.health, `${label}: popup health`);
  assert.equal(await text(info.locator('[data-native-path="hero_stat_details/stat_speed/txt"]')), shelly.speed, `${label}: popup speed`);
  for (const [pathPart, expected] of [
    ['attack_description_txt', shelly.attackDescription],
    ['super_description_txt', shelly.superDescription],
  ]) {
    const actual = await text(info.locator(`[data-native-path="hero_stat_details/${pathPart}"]`));
    assert.equal(plainDescription(actual), plainDescription(expected), `${label}: ${pathPart}`);
  }
  const rows = [
    { source: shelly.attackStats, paths: ['stat_damage', 'stat_range', 'stat_reload', 'stat_special_info'] },
    { source: shelly.superStats, paths: ['stat_super_1', 'stat_super_2', 'stat_super_3', 'stat_super_4'] },
  ];
  for (const group of rows) {
    for (const [index, row] of group.source.entries()) {
      const root = `hero_stat_details/${group.paths[index]}`;
      assert.equal(await text(info.locator(`[data-native-path="${root}/label_txt"]`)), row.label, `${label}: ${root} label`);
      assert.equal(await text(info.locator(`[data-native-path="${root}/txt"]`)), row.value, `${label}: ${root} value`);
    }
  }
  await page.screenshot({ path: path.join(output, `${label}-source-info.png`), fullPage: true });
  return { detail, info };
}

async function finishContext(context, page) {
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  if (report.errors.page.length || report.errors.console.length || report.errors.requests.length || report.errors.http.length) {
    await retainFailureScreenshot(page, activeCase);
  }
  await context.close();
  if (activePage === page) { activePage = null; activeContext = null; activeCase = null; }
}

async function runSelectionAndDetail(viewport) {
  const label = `${viewport.id}-selection-and-detail`;
  const { context, page, traffic } = await makePage(viewport, label);
  try {
    await page.screenshot({ path: path.join(output, `${label}-boot.png`), fullPage: true });

    await activate(page.locator('.native-home [data-action="profile"]').first(), viewport.touch);
    await page.locator('.native-profile').waitFor({ state: 'visible' });
    await activate(page.locator('.native-profile [data-action="profile-favorite"]'), viewport.touch);
    await page.locator('.native-profile-favorites').waitFor({ state: 'visible' });
    await page.locator('.native-profile-favorites #brawler-search').fill('shelly');
    const favoriteCard = page.locator('.native-profile-favorites .native-brawler-card[data-value="shelly"]');
    await favoriteCard.waitFor({ state: 'visible' });
    assert.equal(await favoriteCard.getAttribute('data-action'), 'profile-favorite-select', `${label}: favorite card remains selection-only`);
    await activate(favoriteCard, viewport.touch);
    await page.locator('.native-profile').waitFor({ state: 'visible' });
    const favoriteProfile = await readProfile(page);
    assert.equal(favoriteProfile.favorite, 'shelly', `${label}: favorite selection updates the favorite field`);
    assert.equal(favoriteProfile.selected, 'colt', `${label}: favorite selection preserves current brawler`);
    assert.deepEqual(traffic, { information: [], detailGraph: [] }, `${label}: selection-only route must not load detail data or graph`);
    await page.keyboard.press('Escape');
    await page.locator('.native-profile').waitFor({ state: 'detached' });
    await page.locator('.native-home').waitFor({ state: 'visible' });

    const card = await openCollection(page, viewport.touch, label);
    assert.deepEqual(traffic, { information: [], detailGraph: [] }, `${label}: opening collection still defers detail resources`);
    await activate(card, viewport.touch);
    const { detail, info } = await assertShellyDetail(page, label, viewport.touch);
    assert.equal(traffic.information.length, 1, `${label}: explicit detail requests the pinned brawler info data once`);
    assert.equal(traffic.detailGraph.length, 1, `${label}: explicit detail requests its source graph once`);

    await page.keyboard.press('Escape');
    await info.waitFor({ state: 'detached' });
    assert.equal(await detail.count(), 1, `${label}: closing stats returns to detail`);
    await activate(detail.locator('[data-action="select-current"]'), viewport.touch);
    await page.locator('.native-home:not([hidden])').waitFor({ state: 'visible' });
    const selectedProfile = await readProfile(page);
    assert.equal(selectedProfile.selected, 'shelly', `${label}: select-current updates selected brawler`);
    assert.equal(selectedProfile.favorite, 'shelly', `${label}: select-current preserves the favorite field`);
    assert.equal(traffic.information.length, 1, `${label}: select-current does not request information again`);
    assert.equal(traffic.detailGraph.length, 1, `${label}: select-current does not request the graph again`);
    assertCleanDiagnostics();
    report.cases.push({ label, viewport, bootDeferred: true, profileFavoriteSelectionDeferred: true, explicitDetailLoadedDataAndGraph: true, sourceAuditShellyCompared: true, selectCurrentPreservedFavorite: true, status: 'passed' });
  } catch (error) {
    await retainFailureScreenshot(page, label);
    throw error;
  } finally { await finishContext(context, page); }
}

async function runRecovery(viewport) {
  const label = `${viewport.id}-data-503-reopen`;
  const { context, page, traffic } = await makePage(viewport, label, true);
  try {
    const card = await openCollection(page, viewport.touch, label);
    await page.route(`**${informationPath}`, route => route.fulfill({
      status: 503, contentType: 'text/plain', body: 'Synthetic brawler information outage',
      headers: { 'cache-control': 'no-store' },
    }), { times: 1 });
    const failedResponse = page.waitForResponse(response => pathname(response.url()) === informationPath && response.status() === 503);
    await activate(card, viewport.touch);
    await failedResponse;
    const notice = page.locator('.native-notice');
    await notice.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('.native-notice')?.textContent.includes('COULD NOT LOAD'));
    assert.equal(await page.locator('.native-brawler-detail').count(), 0, `${label}: failed data leaves no partial detail page`);
    assert.equal(traffic.information.length, 1, `${label}: one data request failed`);
    assert.equal(report.expectedSyntheticFailures.filter(item => item.label === label && item.status === 503).length, 1,
      `${label}: the synthetic 503 was retained in diagnostics`);
    await page.screenshot({ path: path.join(output, `${label}-notice.png`), fullPage: true });

    await activate(notice.locator('[data-action="close"]').first(), viewport.touch);
    await notice.waitFor({ state: 'detached' });
    await page.locator('.native-home').waitFor({ state: 'visible' });
    const retryCard = await openCollection(page, viewport.touch, label);
    const successfulResponse = page.waitForResponse(response => pathname(response.url()) === informationPath && response.status() === 200);
    await activate(retryCard, viewport.touch);
    await successfulResponse;
    const { detail } = await assertShellyDetail(page, label, viewport.touch);
    assert.equal(traffic.information.length, 2, `${label}: reopening detail retries the failed info request once`);
    assert.ok(traffic.detailGraph.length >= 1, `${label}: source graph was requested for detail`);
    assert.equal((await readProfile(page)).selected, 'colt', `${label}: detail retry preserves selected brawler`);
    assertCleanDiagnostics();
    report.cases.push({ label, viewport, injectedStatus: 503, userClosedNotice: true, reopenedDetail: true, successfulRetry: true, failedDetailNeverShown: true, status: 'passed' });
  } catch (error) {
    await retainFailureScreenshot(page, label);
    throw error;
  } finally { await finishContext(context, page); }
}

async function runCancellation(viewport) {
  const label = `${viewport.id}-held-data-cancel`;
  const { context, page, traffic } = await makePage(viewport, label);
  let releaseRequest;
  try {
    const card = await openCollection(page, viewport.touch, label);
    let reached;
    const gate = new Promise(resolve => { releaseRequest = resolve; });
    const requestReached = new Promise(resolve => { reached = resolve; });
    await page.route(`**${informationPath}`, async route => {
      reached();
      await gate;
      await route.continue();
    }, { times: 1 });
    await activate(card, viewport.touch);
    await page.locator('.asset-loading').waitFor({ state: 'visible' });
    await requestReached;
    assert.equal(traffic.information.length, 1, `${label}: one data request is held`);
    const lateResponse = page.waitForResponse(response => pathname(response.url()) === informationPath && response.status() === 200, { timeout: 30000 });
    await page.screenshot({ path: path.join(output, `${label}-loading.png`), fullPage: true });

    await activate(page.locator('.asset-loading [data-action="cancel-load"]'), viewport.touch);
    await page.locator('.asset-loading').waitFor({ state: 'detached' });
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.native-brawler-detail').count(), 0, `${label}: cancellation leaves collection open`);
    assert.equal((await readProfile(page)).selected, 'colt', `${label}: cancellation preserves selected brawler`);

    releaseRequest();
    const response = await lateResponse;
    assert.equal(response.status(), 200, `${label}: held information request completes after cancellation`);
    await page.waitForLoadState('networkidle', { timeout: 30000 });
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.native-brawler-detail').count(), 0, `${label}: late completion does not open detail`);
    assert.equal(await page.locator('.native-collection').count(), 1, `${label}: late completion leaves collection available`);

    const nextCard = page.locator('.native-collection .native-brawler-card[data-value="shelly"]');
    await activate(nextCard, viewport.touch);
    const detail = page.locator('.native-brawler-detail');
    await detail.waitFor({ state: 'visible' });
    assert.equal(await text(detail.locator('[data-native-path$="/stat_super/super_txt"]')), shelly.superName, `${label}: next navigation opens detail`);
    assert.equal(traffic.information.length, 1, `${label}: next navigation uses the completed information request`);
    assert.equal(traffic.detailGraph.length, 1, `${label}: next navigation uses the completed graph request`);
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'detached' });
    await page.locator('.native-collection').waitFor({ state: 'visible' });
    assert.equal((await readProfile(page)).selected, 'colt', `${label}: viewing detail does not select the brawler`);
    assertCleanDiagnostics();
    report.cases.push({ label, viewport, heldDataRequest: true, canceledBeforeCompletion: true, lateStatus: 200, detailResurrected: false, nextNavigationSucceeded: true, selectedBrawlerPreserved: true, status: 'passed' });
  } catch (error) {
    await retainFailureScreenshot(page, label);
    throw error;
  } finally {
    try { releaseRequest?.(); } catch {}
    await finishContext(context, page);
  }
}

try {
  browser = await chromium.launch({ headless: true });
  for (const viewport of viewports) {
    await runSelectionAndDetail(viewport);
    await runRecovery(viewport);
    await runCancellation(viewport);
  }
  assertCleanDiagnostics();
  assert.equal(report.expectedSyntheticFailures.filter(item => item.status === 503).length, viewports.length,
    'one injected information-data 503 per viewport');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  report.failedCase = activeCase;
  process.exitCode = 1;
  await retainFailureScreenshot(activePage, activeCase);
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  if (browser) await browser.close();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
