import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174',
  output: process.env.BRAWL_OUTPUT ?? resolve(WEB_DIR, 'test-results/home-trophy-claim'),
  timeout: 90000,
};
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const SEED_ONCE_KEY = 'brawlstars.dev.home-trophy-claim-seeded.v1';
const BUILD_SHA = 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2';
const ROAD_PATH = 'mainscreen_hud_top_left/button_trophy_road';
const ROAD_MARKER_PATH = `${ROAD_PATH}/icon_league_reward`;
const READY_MARKER_PATH = `${ROAD_PATH}/trophy_container/icon_league_reward_big`;
const READY_NOTIFICATION_PATH = `${ROAD_PATH}/trophy_container/notification`;
const CURRENT_PROGRESS_PATH = `${ROAD_PATH}/trophy_container/progress_txt`;
const POWER_POINTS_WALLET_PATH = 'mainscreen_hud_top_right/top_resources_movable/header_power_points_resource/value_txt';
const POWER_POINTS_REWARD_PATH = 'gatcha_screen_generic_power_points_drop/power_count/description_txt';
const VIEWPORTS = [
  { id: '1280x720', width: 1280, height: 720, touch: false },
  { id: '844x390', width: 844, height: 390, touch: true },
];

const seedProfile = {
  version: 1,
  name: 'Home Claim UI Check',
  selected: 'shelly',
  mode: 'GemGrab',
  arena: '',
  difficulty: 'Normal',
  trophies: { shelly: 1 },
  wins: 0,
  played: 0,
  sound: false,
  music: false,
  volume: 0,
  history: [],
  favorite: 'shelly',
  statistics: { highestTrophies: 1, wins3v3: 0, winsShowdown: 0 },
  progression: {
    version: 1,
    build: BUILD_SHA,
    balances: { Coins: 0, PowerPoints: 0, Credits: 0, Bling: 0, Diamonds: 0 },
    claimed: [],
  },
};

const report = {
  schemaVersion: 1,
  status: 'running',
  appUrl: CONFIG.url,
  profileStorageKey: PROFILE_KEY,
  interactionPolicy: 'Compiled UI only; no window.__brawl, app-internal modules, runtime hooks, or forced claim callbacks.',
  seed: { trophies: { shelly: 1 }, highestTrophies: 1, claimed: [], reward: 'TM_1 PowerPoints x200' },
  viewports: [],
  bundle: null,
  checks: [],
  pageErrors: [],
  consoleErrors: [],
  networkFailures: [],
  requestFailures: [],
  expectedAudioAborts: [],
  failureScreenshot: null,
};

let browser;
let activePage;
let activeViewport;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readProfile(page) {
  return page.evaluate(key => {
    const value = localStorage.getItem(key);
    return value === null ? null : JSON.parse(value);
  }, PROFILE_KEY);
}

function assertSeed(profile, label) {
  assert.ok(profile, `${label}: persisted local profile is missing`);
  assert.deepEqual(profile.trophies, { shelly: 1 }, `${label}: current trophies changed`);
  assert.equal(profile.statistics.highestTrophies, 1, `${label}: peak changed`);
  assert.deepEqual(profile.progression.claimed, [], `${label}: claim ledger was not reset for this viewport`);
  assert.deepEqual(profile.progression.balances, seedProfile.progression.balances, `${label}: wallet was not reset for this viewport`);
}

async function verifyCompiledBundle(page) {
  const source = await page.locator('script[type="module"][src]').first().getAttribute('src');
  assert.ok(source, 'Compiled module script is missing');
  const entry = new URL(source, CONFIG.url);
  const response = await page.request.get(entry.href);
  assert.equal(response.status(), 200, `Compiled bundle returned HTTP ${response.status()}`);
  const servedBytes = await response.body();
  const relative = decodeURIComponent(entry.pathname).replace(/^\/+/, '');
  const distRoot = resolve(WEB_DIR, 'dist');
  const distPath = resolve(distRoot, relative);
  assert.ok(distPath.startsWith(distRoot + sep), `Compiled bundle path escaped web/dist: ${entry.pathname}`);
  const diskBytes = await readFile(distPath);
  const bundle = {
    url: entry.pathname,
    distPath: relative,
    sha256: sha256(servedBytes),
    distSha256: sha256(diskBytes),
    bytes: servedBytes.length,
    distBytes: diskBytes.length,
  };
  assert.equal(bundle.sha256, bundle.distSha256, 'The served compiled entry differs from the local dist bundle');
  assert.equal(bundle.bytes, bundle.distBytes, 'The served compiled entry byte count differs from local dist');
  if (report.bundle) assert.deepEqual(bundle, report.bundle, 'Compiled entry changed between viewport runs');
  else report.bundle = bundle;
  return bundle;
}

async function activate(locator, touch) {
  await locator.focus();
  if (touch) await locator.tap();
  else await locator.click();
}

async function savedProgression(page, label) {
  const profile = await readProfile(page);
  assert.ok(profile, `${label}: persisted profile is missing`);
  return profile.progression;
}

async function runViewport(viewport) {
  activeViewport = viewport.id;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
  });
  await context.addInitScript(({ profileKey, seedOnceKey, profile }) => {
    if (sessionStorage.getItem(seedOnceKey) !== '1') {
      localStorage.setItem(profileKey, JSON.stringify(profile));
      sessionStorage.setItem(seedOnceKey, '1');
    }
  }, { profileKey: PROFILE_KEY, seedOnceKey: SEED_ONCE_KEY, profile: seedProfile });

  const page = activePage = await context.newPage();
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.pageErrors.push(`${viewport.id}: ${error.stack ?? error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push(`${viewport.id}: ${message.text()}`);
  });
  page.on('response', response => {
    if (response.status() >= 400) report.networkFailures.push(`${viewport.id}: ${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', request => {
    const failure = { viewport: viewport.id, url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    const path = new URL(failure.url).pathname;
    const expectedMusic = /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(path)
      || path === '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg';
    if (failure.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && expectedMusic) report.expectedAudioAborts.push(failure);
    else report.requestFailures.push(failure);
  });

  const result = {
    viewport: { width: viewport.width, height: viewport.height, touch: viewport.touch },
    initialReadyMarker: null,
    actualRewardPresentation: null,
    acknowledgedProfile: null,
    returnedHome: null,
    afterReload: null,
    duplicateAttempt: null,
  };

  try {
    await page.goto(CONFIG.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    await page.waitForFunction(() => document.querySelector('.native-home')?.getAttribute('hidden') === null);
    const bundle = await verifyCompiledBundle(page);
    const initial = await readProfile(page);
    assertSeed(initial, `${viewport.id} initial`);

    const roadMarker = page.locator(`.native-home [data-native-path="${ROAD_MARKER_PATH}"] [data-home-trophy-reward]`);
    await roadMarker.waitFor({ state: 'visible' });
    assert.equal(await roadMarker.getAttribute('data-home-trophy-index'), '2', `${viewport.id}: initial future reward should be TM_2`);
    assert.equal(await roadMarker.getAttribute('data-home-trophy-reward'), 'reward_profilebutton_1', `${viewport.id}: initial future reward should be Coins`);
    const readyMarker = page.locator(`.native-home [data-native-path="${READY_MARKER_PATH}"] [data-home-trophy-reward]`);
    await readyMarker.waitFor({ state: 'visible' });
    assert.equal(await readyMarker.getAttribute('data-home-trophy-index'), '1', `${viewport.id}: ready reward should be TM_1`);
    assert.equal(await readyMarker.getAttribute('data-home-trophy-reward'), 'reward_profilebutton_12', `${viewport.id}: TM_1 should show Power Points art`);
    const notification = page.locator(`.native-home [data-native-path="${READY_NOTIFICATION_PATH}"]`);
    assert.equal(await notification.count(), 1, `${viewport.id}: ready notification is missing`);
    result.initialReadyMarker = { futureIndex: 2, futureExport: 'reward_profilebutton_1', readyIndex: 1, readyExport: 'reward_profilebutton_12', notificationPresent: true };
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-ready-home.png`) });

    const sourceButton = page.locator(`.native-home [data-action="trophies"][data-native-path="${ROAD_PATH}"]`);
    await activate(sourceButton, viewport.touch);
    await page.waitForSelector('.native-trophies');
    const firstMilestone = page.locator('.native-trophies [data-milestone="1"]');
    await firstMilestone.waitFor({ state: 'visible' });
    await activate(firstMilestone, viewport.touch);

    const rewardDialog = page.locator('.native-reward');
    await rewardDialog.waitFor({ state: 'visible' });
    assert.equal(await rewardDialog.getAttribute('data-reward-index'), '1', `${viewport.id}: unexpected reward index`);
    const quantity = page.locator(`[data-native-path="${POWER_POINTS_REWARD_PATH}"]`);
    await quantity.waitFor({ state: 'visible' });
    const rewardGraph = JSON.parse(await readFile(resolve(WEB_DIR, 'public/assets/native/rewards/ui.json'), 'utf8'));
    const rewardClip = rewardGraph.clips[rewardGraph.exports.gatcha_screen_generic_power_points_drop];
    assert.ok(Number.isInteger(rewardClip.labels.resource_bar_anim));
    await page.waitForTimeout(Math.ceil((rewardClip.labels.resource_bar_anim + 1) / rewardClip.fps * 1000) + 500);
    const rewardText = await rewardDialog.textContent();
    assert.match(rewardText ?? '', /200/, `${viewport.id}: actual Power Points presentation did not show 200`);
    let progression = await savedProgression(page, `${viewport.id} claimed before acknowledgement`);
    assert.deepEqual(progression.claimed, [1], `${viewport.id}: claim ledger should contain only TM_1`);
    assert.equal(progression.balances.PowerPoints, 200, `${viewport.id}: Power Points were not committed before presentation`);
    assert.deepEqual(progression.pendingRewards, [{ index: 1, currency: 'PowerPoints', amount: 200, after: 200 }], `${viewport.id}: persisted receipt differs`);
    result.actualRewardPresentation = { index: 1, quantityPath: POWER_POINTS_REWARD_PATH, textIncludes200: true, committedBalance: 200 };
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-power-points-presentation.png`) });

    await activate(page.locator('.native-reward [data-action="reward-continue"]'), viewport.touch);
    await rewardDialog.waitFor({ state: 'detached' });
    await page.waitForSelector('.native-trophies');
    progression = await savedProgression(page, `${viewport.id} after acknowledgement`);
    assert.deepEqual(progression.claimed, [1], `${viewport.id}: acknowledgement changed the claim index`);
    assert.equal(progression.balances.PowerPoints, 200, `${viewport.id}: acknowledgement changed the wallet`);
    assert.equal('pendingRewards' in progression, false, `${viewport.id}: acknowledged receipt was not cleared`);
    result.acknowledgedProfile = { claimed: progression.claimed, powerPoints: progression.balances.PowerPoints, pendingRewards: false };

    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-trophies', { state: 'detached' });
    await page.waitForFunction(() => document.querySelector('.native-home')?.getAttribute('hidden') === null);
    const returnedFocusPath = await page.evaluate(() => document.activeElement?.getAttribute('data-native-path') ?? null);
    assert.equal(returnedFocusPath, ROAD_PATH, `${viewport.id}: focus did not return to the source Trophy Road button`);
    const currentProgress = page.locator(`.native-home [data-native-path="${CURRENT_PROGRESS_PATH}"]`);
    assert.equal((await currentProgress.textContent())?.trim(), '1', `${viewport.id}: current trophy text changed`);
    assert.equal(await page.locator(`.native-home [data-native-path="${READY_NOTIFICATION_PATH}"]`).count(), 0, `${viewport.id}: ready notification remains after claim`);
    const futureAfterClaim = page.locator(`.native-home [data-native-path="${ROAD_MARKER_PATH}"] [data-home-trophy-reward]`);
    await futureAfterClaim.waitFor({ state: 'visible' });
    assert.equal(await futureAfterClaim.getAttribute('data-home-trophy-index'), '2', `${viewport.id}: future row is not TM_2 after claim`);
    assert.equal(await futureAfterClaim.getAttribute('data-home-trophy-reward'), 'reward_profilebutton_1', `${viewport.id}: future row is not Coins after claim`);
    const wallet = page.locator(`.native-home [data-native-path="${POWER_POINTS_WALLET_PATH}"]`);
    assert.equal((await wallet.textContent())?.trim(), '200', `${viewport.id}: visible Power Points wallet is not 200`);
    let profile = await readProfile(page);
    assert.deepEqual(profile.progression.claimed, [1], `${viewport.id}: persisted claim ledger changed after returning home`);
    assert.equal(profile.progression.balances.PowerPoints, 200, `${viewport.id}: persisted Power Points balance changed after returning home`);
    assert.deepEqual(profile.trophies, { shelly: 1 }, `${viewport.id}: current profile trophies changed`);
    assert.equal(profile.statistics.highestTrophies, 1, `${viewport.id}: profile peak changed`);
    result.returnedHome = { focusedPath: returnedFocusPath, currentTrophyText: '1', walletPowerPoints: '200', readyNotificationPresent: false, futureIndex: 2, futureReward: 'Coins' };
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-claimed-home.png`) });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    await page.waitForFunction(() => document.querySelector('.native-home')?.getAttribute('hidden') === null);
    assert.equal(await page.locator('.native-reward').count(), 0, `${viewport.id}: acknowledged reward replayed on reload`);
    assert.equal(await page.locator(`.native-home [data-native-path="${READY_NOTIFICATION_PATH}"]`).count(), 0, `${viewport.id}: ready notification returned on reload`);
    profile = await readProfile(page);
    assert.deepEqual(profile.progression.claimed, [1], `${viewport.id}: reload duplicated or lost the claim`);
    assert.equal(profile.progression.balances.PowerPoints, 200, `${viewport.id}: reload duplicated or lost the wallet grant`);
    assert.deepEqual(profile.trophies, { shelly: 1 }, `${viewport.id}: reload changed current trophies`);
    assert.equal(profile.statistics.highestTrophies, 1, `${viewport.id}: reload changed peak trophies`);

    await activate(page.locator(`.native-home [data-action="trophies"][data-native-path="${ROAD_PATH}"]`), viewport.touch);
    await page.waitForSelector('.native-trophies');
    assert.equal(await page.locator('.native-reward').count(), 0, `${viewport.id}: opening Trophy Road replayed an acknowledged reward`);
    await activate(page.locator('.native-trophies [data-milestone="1"]'), viewport.touch);
    const duplicateNotice = page.locator('.native-trophy-notice');
    await duplicateNotice.waitFor({ state: 'visible' });
    assert.match(await duplicateNotice.textContent() ?? '', /Collect the previous reward first\./, `${viewport.id}: repeated first claim was not rejected`);
    profile = await readProfile(page);
    assert.deepEqual(profile.progression.claimed, [1], `${viewport.id}: repeated claim changed the ledger`);
    assert.equal(profile.progression.balances.PowerPoints, 200, `${viewport.id}: repeated claim duplicated Power Points`);
    await page.keyboard.press('Escape');
    await duplicateNotice.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-trophies', { state: 'detached' });
    await page.waitForFunction(() => document.querySelector('.native-home')?.getAttribute('hidden') === null);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-native-path') ?? null), ROAD_PATH,
      `${viewport.id}: focus did not return to Trophy Road home source after duplicate rejection`);
    result.afterReload = { rewardReplayed: false, claimed: [1], powerPoints: 200, currentTrophies: 1, peakTrophies: 1 };
    result.duplicateAttempt = { rejected: true, claimed: [1], powerPoints: 200 };
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-reload-home.png`) });

    assert.deepEqual(report.pageErrors.filter(item => item.startsWith(`${viewport.id}:`)), [], `${viewport.id}: page errors`);
    assert.deepEqual(report.consoleErrors.filter(item => item.startsWith(`${viewport.id}:`)), [], `${viewport.id}: console errors`);
    assert.deepEqual(report.networkFailures.filter(item => item.startsWith(`${viewport.id}:`)), [], `${viewport.id}: HTTP errors`);
    assert.deepEqual(report.requestFailures.filter(item => item.viewport === viewport.id), [], `${viewport.id}: failed requests`);
    report.checks.push(`${viewport.id}: first PowerPoints claim, real receipt acknowledgement, home notification/focus update, TM_2 Coins future, reload persistence and duplicate rejection`);
    report.viewports.push(result);
  } catch (error) {
    report.status = 'failed';
    report.error = String(error?.stack ?? error);
    report.failedViewport = viewport.id;
    report.failureScreenshot = `${viewport.id}-failure.png`;
    await page.screenshot({ path: resolve(CONFIG.output, report.failureScreenshot), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    activePage = null;
    await context.close();
  }
}

await mkdir(CONFIG.output, { recursive: true });
try {
  browser = await chromium.launch({ headless: true });
  for (const viewport of VIEWPORTS) await runViewport(viewport);
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.networkFailures, []);
  assert.deepEqual(report.requestFailures, []);
  assert.equal(report.viewports.length, VIEWPORTS.length);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error ??= String(error?.stack ?? error);
  report.failedViewport ??= activeViewport;
  if (activePage && !report.failureScreenshot) {
    report.failureScreenshot = `${activeViewport}-failure.png`;
    await activePage.screenshot({ path: resolve(CONFIG.output, report.failureScreenshot), fullPage: true }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await writeFile(resolve(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, bundle: report.bundle, viewports: report.viewports.length, failedViewport: report.failedViewport, error: report.error }));
}
