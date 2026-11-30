import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { waitForNativeArtwork } from '../../support/native-artwork-ready.mjs';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174',
  output: process.env.BRAWL_OUTPUT ?? resolve(WEB_DIR, 'test-results/opaque-rewards'),
  timeout: 90000,
};
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const BUILD_SHA = 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2';
const ROAD_PATH = 'mainscreen_hud_top_left/button_trophy_road';
const POWER_POINTS_WALLET_PATH = 'mainscreen_hud_top_right/top_resources_movable/header_power_points_resource/value_txt';
const POWER_POINTS_REWARD_PATH = 'gatcha_screen_generic_power_points_drop/power_count/description_txt';
const SAMPLE_MS = 600;
const VIEWPORTS = [
  { id: '1280x720', width: 1280, height: 720, touch: false },
  { id: '844x390', width: 844, height: 390, touch: true },
];
const DRAW_METHODS = [
  'drawArrays',
  'drawElements',
  'drawRangeElements',
  'drawArraysInstanced',
  'drawElementsInstanced',
];

const seedProfile = {
  version: 1,
  name: 'Opaque Reward Draw Check',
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
  artworkReadinessHelperSha256: createHash('sha256').update(await readFile(new URL('../../support/native-artwork-ready.mjs', import.meta.url))).digest('hex'),
  status: 'running',
  appUrl: CONFIG.url,
  scope: 'WebGL2 draw-method invocation counts for canvas #game only. Counts are not FPS, GPU timing, or Android performance.',
  interactionPolicy: 'Normal UI buttons only. addInitScript seeds the local profile and wraps WebGL2 draw methods as counters; no app internals or application state are read.',
  probe: { methods: DRAW_METHODS, canvasId: 'game', sampleMs: SAMPLE_MS },
  seed: { selected: 'shelly', trophies: 1, highestTrophies: 1, claimed: [], balances: { Coins: 0, PowerPoints: 0, Credits: 0, Bling: 0, Diamonds: 0 }, firstClaim: 'TM_1 PowerPoints x200' },
  bundle: null,
  viewports: [],
  pageErrors: [],
  consoleErrors: [],
  networkErrors: [],
  requestFailures: [],
  expectedAudioAborts: [],
};

let browser;
let activeViewport;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function verifyCompiledBundle(page) {
  const source = await page.locator('script[type="module"][src^="/assets/index-"]').first().getAttribute('src');
  assert.ok(source, 'Compiled Vite entry script is missing');
  const entry = new URL(source, CONFIG.url);
  const response = await page.request.get(entry.href);
  assert.equal(response.status(), 200, `Compiled entry returned HTTP ${response.status()}`);
  const servedBytes = await response.body();
  const relative = decodeURIComponent(entry.pathname).replace(/^\/+/, '');
  const distRoot = resolve(WEB_DIR, 'dist');
  const distPath = resolve(distRoot, relative);
  assert.ok(distPath.startsWith(distRoot + sep), `Compiled entry path escaped web/dist: ${entry.pathname}`);
  const diskBytes = await readFile(distPath);
  const bundle = { path: entry.pathname, sha256: sha256(servedBytes), distSha256: sha256(diskBytes), bytes: servedBytes.length, distBytes: diskBytes.length };
  assert.equal(bundle.sha256, bundle.distSha256, 'Served compiled entry differs from current dist bytes');
  assert.equal(bundle.bytes, bundle.distBytes, 'Served compiled entry differs in size from dist');
  if (report.bundle) assert.deepEqual(bundle, report.bundle, 'Compiled entry changed during the viewport runs');
  else report.bundle = bundle;
  return bundle;
}

async function activate(locator, touch) {
  await locator.focus();
  if (touch) await locator.tap();
  else await locator.click();
}

async function sampleDraws(page, label) {
  const available = await page.evaluate(() => window.__opaqueDrawProbe?.available === true);
  assert.equal(available, true, `${label}: WebGL2 draw probe is unavailable`);
  await page.evaluate(() => window.__opaqueDrawProbe.reset());
  await page.waitForTimeout(SAMPLE_MS);
  const sample = await page.evaluate(() => window.__opaqueDrawProbe.snapshot());
  assert.deepEqual(sample.missingMethods, [], `${label}: required WebGL2 draw methods were not instrumented`);
  return { label, sampleMs: SAMPLE_MS, ...sample };
}

async function runViewport(viewport, rewardCueWaitMs) {
  activeViewport = viewport.id;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
  });
  await context.addInitScript(({ profileKey, profile, methods }) => {
    if (window !== window.top) return;
    localStorage.setItem(profileKey, JSON.stringify(profile));
    const counts = Object.fromEntries(methods.map(method => [method, 0]));
    const missingMethods = [];
    const available = typeof WebGL2RenderingContext === 'function';
    if (available) {
      const prototype = WebGL2RenderingContext.prototype;
      for (const method of methods) {
        const original = prototype[method];
        if (typeof original !== 'function') { missingMethods.push(method); continue; }
        Object.defineProperty(prototype, method, {
          configurable: true,
          writable: true,
          value: function (...args) {
            if (this.canvas?.id === 'game') counts[method]++;
            return Reflect.apply(original, this, args);
          },
        });
      }
    }
    Object.defineProperty(window, '__opaqueDrawProbe', {
      configurable: false,
      value: {
        available,
        missingMethods,
        reset() { for (const method of methods) counts[method] = 0; },
        snapshot() { return { available, missingMethods: [...missingMethods], counts: { ...counts }, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }; },
      },
    });
  }, { profileKey: PROFILE_KEY, profile: seedProfile, methods: DRAW_METHODS });

  const page = await context.newPage();
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.pageErrors.push(`${viewport.id}: ${error.stack ?? error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push(`${viewport.id}: ${message.text()}`);
  });
  page.on('response', response => {
    if (response.status() >= 400) report.networkErrors.push(`${viewport.id}: HTTP ${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', request => {
    const failure = { viewport: viewport.id, url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    const expectedMusic = /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(failure.url)
      || new URL(failure.url).pathname === '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg';
    if (failure.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && expectedMusic) report.expectedAudioAborts.push(failure);
    else report.requestFailures.push(failure);
  });

  const result = { viewport: { width: viewport.width, height: viewport.height, touch: viewport.touch }, bundle: null, samples: {} };
  try {
    await page.goto(CONFIG.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    await page.waitForFunction(() => document.querySelector('.native-home')?.getAttribute('hidden') === null);
    result.bundle = await verifyCompiledBundle(page);
    result.artwork = await waitForNativeArtwork(page);
    await page.waitForFunction(() => window.__opaqueDrawProbe?.snapshot().total > 0, undefined, { timeout: CONFIG.timeout });

    await page.waitForTimeout(300);
    result.samples.lobbyBeforeRoad = await sampleDraws(page, `${viewport.id} lobby before Trophy Road`);
    assert.ok(result.samples.lobbyBeforeRoad.total > 0, `${viewport.id}: draw probe did not observe lobby submissions`);

    const sourceButton = page.locator('.native-home [data-action="trophies"][data-native-path="mainscreen_hud_top_left/button_trophy_road"]');
    await activate(sourceButton, viewport.touch);
    const road = page.locator('.native-trophies');
    await road.waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
    result.samples.trophyRoad = await sampleDraws(page, `${viewport.id} Trophy Road`);
    assert.equal(result.samples.trophyRoad.total, 0, `${viewport.id}: WebGL2 draws continued behind opaque Trophy Road`);

    const firstMilestone = page.locator('.native-trophies [data-milestone="1"]');
    await firstMilestone.waitFor({ state: 'visible' });
    await activate(firstMilestone, viewport.touch);
    const reward = page.locator('.native-reward');
    await reward.waitFor({ state: 'visible' });
    assert.equal(await reward.getAttribute('data-reward-index'), '1', `${viewport.id}: first claim opened the wrong reward`);
    const quantity = page.locator(`[data-native-path="${POWER_POINTS_REWARD_PATH}"]`);
    await quantity.waitFor({ state: 'visible' });
    await page.waitForTimeout(rewardCueWaitMs);
    assert.match(await reward.textContent() ?? '', /200/, `${viewport.id}: actual TM_1 reward presentation did not show 200`);
    result.samples.reward = await sampleDraws(page, `${viewport.id} Power Points reward`);
    assert.equal(result.samples.reward.total, 0, `${viewport.id}: WebGL2 draws continued behind opaque reward presentation`);

    await activate(page.locator('.native-reward [data-action="reward-continue"]'), viewport.touch);
    await reward.waitFor({ state: 'detached' });
    await road.waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    result.samples.trophyRoadAfterAcknowledgement = await sampleDraws(page, `${viewport.id} Trophy Road after reward acknowledgement`);
    assert.equal(result.samples.trophyRoadAfterAcknowledgement.total, 0, `${viewport.id}: WebGL2 draws resumed after acknowledgement while Trophy Road stayed open`);

    await page.keyboard.press('Escape');
    await road.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.querySelector('.native-home')?.getAttribute('hidden') === null);
    const wallet = page.locator(`.native-home [data-native-path="${POWER_POINTS_WALLET_PATH}"]`);
    await page.waitForFunction(path => document.querySelector(`.native-home [data-native-path="${path}"]`)?.textContent?.trim() === '200', POWER_POINTS_WALLET_PATH);
    await waitForNativeArtwork(page);
    await page.waitForFunction(() => window.__opaqueDrawProbe?.snapshot().total > 0, undefined, { timeout: CONFIG.timeout });
    result.samples.lobbyAfterEscape = await sampleDraws(page, `${viewport.id} lobby after Escape`);
    assert.ok(result.samples.lobbyAfterEscape.total > 0, `${viewport.id}: lobby draw submissions did not resume after Escape`);
    assert.equal((await wallet.textContent())?.trim(), '200', `${viewport.id}: top-right Power Points wallet did not reflect the claim`);

    report.viewports.push(result);
  } catch (error) {
    await page.screenshot({ path: resolve(CONFIG.output, `${viewport.id}-failure.png`), timeout: 10000 }).catch(() => {});
    const diagnostic = await page.evaluate(() => ({ visibility: document.visibilityState, text: document.body.innerText, probe: window.__opaqueDrawProbe?.snapshot() })).catch(() => null);
    await writeFile(resolve(CONFIG.output, `${viewport.id}-failure.json`), JSON.stringify({ error: String(error), diagnostic }, null, 2));
    throw error;
  } finally {
    await context.close();
  }
}

const rewardGraph = JSON.parse(await readFile(resolve(WEB_DIR, 'public/assets/native/rewards/ui.json'), 'utf8'));
const rewardClip = rewardGraph.clips[rewardGraph.exports.gatcha_screen_generic_power_points_drop];
const rewardCueFrame = rewardClip?.labels?.resource_bar_anim;
assert.ok(Number.isInteger(rewardCueFrame) && Number.isFinite(rewardClip.fps) && rewardClip.fps > 0, 'Power Points reward cue frame is missing');
const rewardCueWaitMs = Math.ceil((rewardCueFrame + 1) / rewardClip.fps * 1000) + 500;
report.probe.rewardCue = { root: 'gatcha_screen_generic_power_points_drop', label: 'resource_bar_anim', frame: rewardCueFrame, fps: rewardClip.fps, waitMs: rewardCueWaitMs };

await mkdir(CONFIG.output, { recursive: true });
try {
  browser = await chromium.launch({ headless: true });
  for (const viewport of VIEWPORTS) await runViewport(viewport, rewardCueWaitMs);
  assert.equal(report.viewports.length, VIEWPORTS.length);
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.networkErrors, []);
  assert.deepEqual(report.requestFailures, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error?.stack ?? error);
  report.failedViewport = activeViewport;
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await writeFile(resolve(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, bundle: report.bundle, viewports: report.viewports.length, networkErrors: report.networkErrors, requestFailures: report.requestFailures, error: report.error }));
}
