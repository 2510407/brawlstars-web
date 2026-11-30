import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174',
  output: process.env.BRAWL_OUTPUT ?? resolve(WEB_DIR, 'test-results/profile-favorites-route'),
  timeout: 60000,
};
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const SEED_ONCE_KEY = 'brawlstars.dev.profile-favorites-route-seeded.v1';
const COLLECTION_PATH = '/assets/native/current_collection/ui.json';
const HOME_PROFILE = '.native-home [data-action="profile"]';
const PROFILE_FAVORITE = '.native-profile [data-action="profile-favorite"]';
const PROFILE_FAVORITE_LABEL = '.native-profile [data-native-path="popup_profile/button_favorite_brawler/txt"]';
const VIEWPORTS = [
  { id: '1280x720', width: 1280, height: 720, touch: false },
  { id: '844x390', width: 844, height: 390, touch: true },
];

const seedProfile = {
  version: 1,
  name: 'Favorite Route Check',
  selected: 'shelly',
  mode: 'GemGrab',
  arena: '',
  difficulty: 'Normal',
  trophies: { shelly: 23 },
  wins: 0,
  played: 0,
  sound: false,
  music: false,
  volume: 0.35,
  soundVolume: 0,
  musicVolume: 0,
  history: [],
  favorite: 'shelly',
  statistics: { highestTrophies: 23, wins3v3: 0, winsShowdown: 0 },
};

const report = {
  schemaVersion: 1,
  status: 'running',
  appUrl: CONFIG.url,
  profileStorageKey: PROFILE_KEY,
  interactionPolicy: 'Compiled UI only; visible mouse/touch/keyboard actions and persisted local profile record. No app internals or forced callbacks.',
  networkPreference: 'Data Saver enabled to verify on-demand loading, retry, and cancellation without speculative prefetch.',
  collectionGraphPath: COLLECTION_PATH,
  bundle: null,
  viewports: [],
  cancellationCases: [],
  expectedSyntheticFailures: [],
  expectedAudioAborts: [],
  unexpectedHttpFailures: [],
  unexpectedRequestFailures: [],
  pageErrors: [],
  consoleErrors: [],
  failureScreenshot: null,
};

let browser;
let activePage;
let activeViewport;

function pathname(url) {
  try { return new URL(url).pathname; } catch { return url; }
}

function listenForDiagnostics(page, label) {
  page.on('pageerror', error => report.pageErrors.push(`${label}: ${error.stack ?? error.message}`));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    if (pathname(message.location().url) === COLLECTION_PATH && /503/.test(message.text())) {
      report.expectedSyntheticFailures.push({label, console: message.text(), path: COLLECTION_PATH});
    } else report.consoleErrors.push(`${label}: ${message.text()}`);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const path = pathname(response.url());
    if (path === COLLECTION_PATH && response.status() === 503) {
      report.expectedSyntheticFailures.push({ label, status: 503, path });
    } else report.unexpectedHttpFailures.push({ label, status: response.status(), path });
  });
  page.on('requestfailed', request => {
    const path = pathname(request.url());
    const error = request.failure()?.errorText ?? 'unknown';
    const expectedMusic = /^\/assets\/audio\/(?:menu|battle|shot)\.ogg$/.test(path)
      || path === '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg';
    if (expectedMusic && request.resourceType() === 'media' && error === 'net::ERR_ABORTED') {
      report.expectedAudioAborts.push({ label, path, error });
    } else report.unexpectedRequestFailures.push({ label, path, error });
  });
}

function collectionRequestCounter(page) {
  const paths = [];
  page.on('request', request => {
    if (pathname(request.url()) === COLLECTION_PATH) paths.push(request.url());
  });
  return { paths, count: () => paths.length };
}

async function readProfile(page) {
  return page.evaluate(key => {
    const serialized = localStorage.getItem(key);
    return serialized === null ? null : JSON.parse(serialized);
  }, PROFILE_KEY);
}

async function assertProfileIdentity(page, favorite, label) {
  const profile = await readProfile(page);
  assert.ok(profile, `${label}: persisted profile missing`);
  assert.equal(profile.favorite, favorite, `${label}: favorite profile field`);
  assert.equal(profile.selected, 'shelly', `${label}: selected brawler must stay Shelly`);
  assert.equal(profile.trophies.shelly, 23, `${label}: unrelated Shelly trophies changed`);
  return profile;
}

async function activate(locator, touch) {
  await locator.waitFor({ state: 'visible' });
  await locator.focus();
  if (touch) await locator.tap();
  else await locator.click();
}

async function verifyCompiledBundle(page) {
  const source = await page.locator('script[type="module"][src^="/assets/index-"]').first().getAttribute('src');
  assert.ok(source, 'Compiled module entry was not found');
  const entry = new URL(source, CONFIG.url);
  const response = await page.request.get(entry.href);
  assert.equal(response.status(), 200, `Compiled entry returned HTTP ${response.status()}`);
  const served = await response.body();
  const relative = decodeURIComponent(entry.pathname).replace(/^\/+/, '');
  const distRoot = resolve(WEB_DIR, 'dist');
  const distPath = resolve(distRoot, relative);
  assert.ok(distPath.startsWith(distRoot + sep), `Compiled asset path escaped web/dist: ${entry.pathname}`);
  const disk = await readFile(distPath);
  const bundle = {
    url: entry.pathname,
    sha256: createHash('sha256').update(served).digest('hex'),
    bytes: served.length,
    distSha256: createHash('sha256').update(disk).digest('hex'),
    distBytes: disk.length,
  };
  assert.equal(bundle.sha256, bundle.distSha256, 'Served bundle differs from local compiled dist');
  assert.equal(bundle.bytes, bundle.distBytes, 'Served and local bundle byte counts differ');
  if (report.bundle) assert.deepEqual(bundle, report.bundle, 'Compiled bundle changed between contexts');
  else report.bundle = bundle;
  return bundle;
}

async function makeContext(viewport, label) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
  });
  context.setDefaultTimeout(CONFIG.timeout);
  await context.addInitScript(({ profileKey, onceKey, profile }) => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
    if (sessionStorage.getItem(onceKey) !== '1') {
      localStorage.setItem(profileKey, JSON.stringify(profile));
      sessionStorage.setItem(onceKey, '1');
    }
  }, { profileKey: PROFILE_KEY, onceKey: SEED_ONCE_KEY, profile: seedProfile });
  const page = await context.newPage();
  listenForDiagnostics(page, label);
  return { context, page, graphRequests: collectionRequestCounter(page) };
}

async function openProfile(page, touch, label, expectedFavorite = 'shelly') {
  await activate(page.locator(HOME_PROFILE).first(), touch);
  await page.locator('.native-profile').waitFor({ state: 'visible' });
  await assertProfileIdentity(page, expectedFavorite, `${label} opened profile`);
}

async function verifyResize(page, viewport, label) {
  const favorite = page.locator(PROFILE_FAVORITE);
  await favorite.focus();
  const oldScale = await page.locator('.native-profile').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
  const resized = { width: viewport.width - 32, height: viewport.height - 18 };
  await page.setViewportSize(resized);
  await page.waitForFunction(old => {
    const profile = document.querySelector('.native-profile');
    return profile && Number(profile.style.getPropertyValue('--ui-scale')) !== old;
  }, oldScale);
  await page.locator('.native-profile').waitFor({ state: 'visible' });
  assert.equal(await page.locator(PROFILE_FAVORITE).count(), 1, `${label}: resize lost Profile Favorite action`);
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await page.locator('.native-profile').waitFor({ state: 'visible' });
}

async function runViewport(viewport) {
  activeViewport = viewport.id;
  const label = `${viewport.id}: favorite and retry`;
  const { context, page, graphRequests } = await makeContext(viewport, label);
  activePage = page;
  const attempts = [];
  let inject503 = true;
  await page.route(`**${COLLECTION_PATH}`, async route => {
    attempts.push('requested');
    if (inject503) {
      inject503 = false;
      await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Synthetic collection graph outage' });
    } else await route.continue();
  });

  try {
    await page.goto(CONFIG.url, { waitUntil: 'domcontentloaded' });
    await page.locator('.native-home').waitFor({ state: 'visible' });
    const bundle = await verifyCompiledBundle(page);
    assert.equal(graphRequests.count(), 0, `${viewport.id}: boot requested current_collection graph`);
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-fresh-home.png`) });

    await openProfile(page, viewport.touch, viewport.id);
    assert.equal(graphRequests.count(), 0, `${viewport.id}: opening Profile requested current_collection graph`);
    await verifyResize(page, viewport, viewport.id);
    assert.equal(graphRequests.count(), 0, `${viewport.id}: resizing Profile requested current_collection graph`);

    const firstFailure = page.waitForResponse(response => pathname(response.url()) === COLLECTION_PATH && response.status() === 503);
    await activate(page.locator(PROFILE_FAVORITE), viewport.touch);
    await firstFailure;
    await page.locator('.native-notice').waitFor({ state: 'visible' });
    const retry = page.locator('.native-notice [data-action="profile-favorite"]');
    await retry.waitFor({ state: 'visible' });
    assert.equal(graphRequests.count(), 1, `${viewport.id}: expected one failed lazy graph request`);
    assert.equal(await page.locator('.native-profile-favorites').count(), 0, `${viewport.id}: failed graph opened a partial favorite picker`);
    const retryResponse = page.waitForResponse(response => pathname(response.url()) === COLLECTION_PATH && response.status() === 200);
    await activate(retry, viewport.touch);
    await page.locator('.native-profile-favorites').waitFor({ state: 'visible' });
    await retryResponse;
    assert.equal(graphRequests.count(), 2, `${viewport.id}: retry did not make exactly one fresh request`);
    assert.equal(await page.locator('.native-profile-favorites [data-action="profile-favorite-select"]').count(), 111,
      `${viewport.id}: favorite picker did not present the complete source brawler roster`);
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-favorite-picker.png`) });

    const pickerScale = await page.locator('.native-profile-favorites').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    await page.setViewportSize({ width: viewport.width - 24, height: viewport.height - 12 });
    await page.waitForFunction(old => {
      const picker = document.querySelector('.native-profile-favorites');
      return picker && Number(picker.style.getPropertyValue('--ui-scale')) !== old;
    }, pickerScale);
    await page.locator('.native-profile-favorites').waitFor({ state: 'visible' });
    assert.equal(graphRequests.count(), 2, `${viewport.id}: resizing the loaded picker refetched the graph`);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.locator('.native-profile-favorites').waitFor({ state: 'visible' });

    const sortTrigger = () => page.locator('.native-profile-favorites [data-action="sort-brawlers"]');
    const firstBeforeSorting = await page.locator('.native-profile-favorites [data-action="profile-favorite-select"]').first().getAttribute('data-value');
    await activate(sortTrigger(), viewport.touch);
    const menu = page.locator('.native-profile-favorites [role="menu"]');
    await menu.waitFor({ state: 'visible' });
    assert.equal(await menu.locator('[role="menuitemradio"]').count(), 10, `${viewport.id}: favorite sorting menu is incomplete`);
    await activate(menu.locator('[data-action="collection-sort-choice"][data-value="7"]'), viewport.touch);
    await menu.waitFor({ state: 'detached' });
    assert.notEqual(await page.locator('.native-profile-favorites [data-action="profile-favorite-select"]').first().getAttribute('data-value'), firstBeforeSorting,
      `${viewport.id}: alphabetical choice did not reorder the favorite picker`);
    assert.equal(await sortTrigger().evaluate(node => node === document.activeElement), true, `${viewport.id}: sort choice did not restore trigger focus`);
    await assertProfileIdentity(page, 'shelly', `${viewport.id} sorting preserves favorite and selected`);
    await activate(sortTrigger(), viewport.touch);
    await menu.waitFor({ state: 'visible' });
    assert.equal(await menu.locator('[data-value="7"]').getAttribute('aria-checked'), 'true', `${viewport.id}: favorite sorting choice was not retained`);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.native-profile-favorites').count(), 1, `${viewport.id}: Escape on sort menu closed the favorite picker`);
    assert.equal(await sortTrigger().evaluate(node => node === document.activeElement), true, `${viewport.id}: Escape did not restore the favorite sort trigger`);

    await activate(page.locator('.native-profile-favorites [data-action="profile-favorite-select"][data-value="colt"]'), viewport.touch);
    await page.locator('.native-profile-favorites').waitFor({ state: 'detached' });
    await page.locator('.native-profile').waitFor({ state: 'visible' });
    await assertProfileIdentity(page, 'colt', `${viewport.id} after favorite selection`);
    assert.match(await page.locator(PROFILE_FAVORITE_LABEL).textContent() ?? '', /COLT/i,
      `${viewport.id}: profile did not display Colt as favorite`);
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-colt-profile.png`) });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.native-home').waitFor({ state: 'visible' });
    assert.equal(graphRequests.count(), 2, `${viewport.id}: reload boot requested the collection graph`);
    await openProfile(page, viewport.touch, `${viewport.id} after reload`, 'colt');
    await assertProfileIdentity(page, 'colt', `${viewport.id} persisted favorite`);
    assert.match(await page.locator(PROFILE_FAVORITE_LABEL).textContent() ?? '', /COLT/i,
      `${viewport.id}: reload did not render the saved favorite`);
    assert.equal(graphRequests.count(), 2, `${viewport.id}: reopening Profile after reload requested the collection graph`);
    assert.deepEqual(attempts, ['requested', 'requested'], `${viewport.id}: lazy graph request/retry sequence`);
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-reloaded-profile.png`) });

    report.viewports.push({
      viewport: { width: viewport.width, height: viewport.height, touch: viewport.touch },
      bundle,
      bootAndProfileGraphRequests: 0,
      lazyFavoriteGraphResponses: [503, 200],
      retryAction: 'profile-favorite',
      favoriteAfterSelectionAndReload: 'colt',
      selectedAfterSelectionAndReload: 'shelly',
      unrelatedTrophiesAfterSelectionAndReload: 23,
      resizeChecks: ['profile', 'loaded favorite picker'],
      favoriteSorting: { choices: 10, alphabetical: true, selectionPreserved: true, escapeFocus: true },
    });
  } catch (error) {
    report.status = 'failed';
    report.error = String(error?.stack ?? error);
    report.failedViewport = viewport.id;
    report.failureScreenshot = `${viewport.id}-failure.png`;
    await page.screenshot({ path: resolve(CONFIG.output, report.failureScreenshot), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

async function runCancellation(viewport) {
  activeViewport = viewport.id;
  const label = `${viewport.id}: cancel delayed favorite graph`;
  const { context, page, graphRequests } = await makeContext(viewport, label);
  activePage = page;
  let release;
  const gate = new Promise(resolveGate => { release = resolveGate; });
  let heldRouteSeen = false;
  await page.route(`**${COLLECTION_PATH}`, async route => {
    heldRouteSeen = true;
    await gate;
    await route.continue();
  });

  try {
    await page.goto(CONFIG.url, { waitUntil: 'domcontentloaded' });
    await page.locator('.native-home').waitFor({ state: 'visible' });
    const bundle = await verifyCompiledBundle(page);
    assert.equal(graphRequests.count(), 0, `${label}: boot requested collection graph`);
    await openProfile(page, viewport.touch, label);
    assert.equal(graphRequests.count(), 0, `${label}: opening Profile requested collection graph`);
    const profileScaleBeforeLoading = await page.locator('.native-profile').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    await activate(page.locator(PROFILE_FAVORITE), viewport.touch);
    await page.locator('.asset-loading [data-action="cancel-load"]').waitFor({ state: 'visible' });
    assert.equal(heldRouteSeen, true, `${label}: Favorite did not start the lazy graph request`);
    assert.equal(graphRequests.count(), 1, `${label}: expected one held graph request`);
    const delayedResponse = page.waitForResponse(response => pathname(response.url()) === COLLECTION_PATH && response.status() === 200);
    void delayedResponse.catch(() => {});

    await page.setViewportSize({ width: viewport.width - 32, height: viewport.height - 18 });
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.asset-loading').count(), 1, `${label}: resize dismissed the pending request`);

    await page.keyboard.press('Escape');
    await page.locator('.asset-loading').waitFor({ state: 'detached' });
    await page.locator('.native-profile').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.native-profile-favorites').count(), 0, `${label}: Escape did not return to Profile`);
    assert.equal(await page.locator(PROFILE_FAVORITE).evaluate(node => document.activeElement === node), true,
      `${label}: Escape did not restore focus to Favorite`);
    const profileScaleAfterCancellation = await page.locator('.native-profile').evaluate(node => Number(node.style.getPropertyValue('--ui-scale')));
    assert.notEqual(profileScaleAfterCancellation, profileScaleBeforeLoading, `${label}: cancellation left Profile at its pre-resize scale`);

    await page.setViewportSize({ width: viewport.width - 48, height: viewport.height - 27 });
    await page.waitForFunction(previous => Number(document.querySelector('.native-profile')?.style.getPropertyValue('--ui-scale')) !== previous, profileScaleAfterCancellation);
    assert.equal(await page.locator(PROFILE_FAVORITE).evaluate(node => document.activeElement === node), true,
      `${label}: resizing Profile lost the restored Favorite focus`);

    release();
    await delayedResponse;
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.native-profile-favorites').count(), 0, `${label}: late graph arrival resurrected the picker`);
    assert.equal(await page.locator('.native-profile').count(), 1, `${label}: late graph arrival replaced Profile`);
    assert.equal(await page.locator(PROFILE_FAVORITE).evaluate(node => document.activeElement === node), true,
      `${label}: late graph arrival moved focus away from Favorite`);
    await assertProfileIdentity(page, 'shelly', `${label} unchanged profile`);
    report.cancellationCases.push({
      viewport: { width: viewport.width, height: viewport.height, touch: viewport.touch },
      bundle,
      startupAndProfileGraphRequests: 0,
      heldFavoriteGraphRequest: true,
      escapeReturnedToProfile: true,
      focusRestoredToFavorite: true,
      focusPreservedAcrossSubsequentResize: true,
      lateResponseStatus: 200,
      lateResponseResurrectedPicker: false,
      persistedProfileChanged: false,
      resizeWhileLoading: { before: profileScaleBeforeLoading, after: profileScaleAfterCancellation },
    });
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-cancelled-profile.png`) });
  } catch (error) {
    report.status = 'failed';
    report.error = String(error?.stack ?? error);
    report.failedViewport = `${viewport.id}-cancellation`;
    report.failureScreenshot = `${viewport.id}-cancellation-failure.png`;
    await page.screenshot({ path: resolve(CONFIG.output, report.failureScreenshot), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    release();
    await context.close();
  }
}

await mkdir(CONFIG.output, { recursive: true });
try {
  browser = await chromium.launch({ headless: true });
  for (const viewport of VIEWPORTS) await runViewport(viewport);
  for (const viewport of VIEWPORTS) await runCancellation(viewport);
  assert.deepEqual(report.unexpectedHttpFailures, []);
  assert.deepEqual(report.unexpectedRequestFailures, []);
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.equal(report.viewports.length, VIEWPORTS.length);
  assert.equal(report.cancellationCases.length, VIEWPORTS.length);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error ??= String(error?.stack ?? error);
  report.failedViewport ??= activeViewport;
  if (activePage && !activePage.isClosed() && !report.failureScreenshot) {
    report.failureScreenshot = `${activeViewport}-failure.png`;
    await activePage.screenshot({ path: resolve(CONFIG.output, report.failureScreenshot), fullPage: true }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await writeFile(resolve(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ status: report.status, bundle: report.bundle, viewports: report.viewports.length, cancellations: report.cancellationCases.length, failure: report.error }));
