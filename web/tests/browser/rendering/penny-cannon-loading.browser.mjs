import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const WEB_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? path.join(WEB_DIR, 'test-results/penny-cannon-loading');
const profileKey = 'brawlstars.dev.profile.v1';
const combatExtension = /^\/assets\/native\/penny_cannon_combat\/combat\.[\w-]+\.json$/;
const cannonPrefix = '/assets/native/penny_cannon';
const windowPrefix = '/assets/native/penny_atlas_windows/';
const windowModule = await readFile(new URL('../../../src/render/combat/penny-atlas-window-build.ts', import.meta.url), 'utf8');
const windowBuild = JSON.parse(windowModule.slice(windowModule.indexOf('{'), windowModule.lastIndexOf('}') + 1));
const effectGraphPaths = Object.entries(windowBuild.graphs).filter(([original]) => original.startsWith(`${cannonPrefix}_fx/graphs/`)).map(([, entry]) => entry.path);
const materials = JSON.parse(await readFile(new URL('../../../public/assets/native/penny_cannon_runtime/native-material-manifest.json', import.meta.url), 'utf8'));
const texturePaths = Object.values(materials.textures).map(entry => entry.path);
const profile = {
  version: 1, name: 'Penny cannon loading', selected: 'penny', mode: 'GemGrab', arena: '', difficulty: 'Normal',
  trophies: {}, wins: 0, played: 0, sound: false, music: false, volume: 0.35, soundVolume: 0, musicVolume: 0, history: [],
};
const viewports = [
  { id: 'desktop1280x720', width: 1280, height: 720, touch: false },
  { id: 'touch844x390', width: 844, height: 390, touch: true },
];

const report = {
  schemaVersion: 1, status: 'running', url, selected: 'penny', viewports,
  fixture: { profileKey, selected: 'penny', sound: false, music: false },
  bundleChecks: [], cases: [], expectedSyntheticFailures: [], expectedSyntheticConsole: [], expectedAudioAborts: [], expectedCanceledExtensionRequests: [],
  errors: { page: [], console: [], requests: [], http: [] },
  limits: [
    'UI-only Playwright coverage: visible Play and Back controls, rendered match scene, and network responses; no private app hooks or post-boot app-state writes.',
    'The single injected fault is one HTTP 503 for the Penny combat extension JSON. Model hash corruption is not injected in this run.',
    'The failed-load retry closes the visible error notice and invokes Play again because the notice currently offers only OK.',
    'Cancellation coverage is recorded only when the visible arena-loading shell exposes its Back action; no unsupported Escape behavior is assumed.',
    'The cancellation observation waits for the shared model and five material response bodies, then observes the lobby for one second; internal promise completion is not inspected.',
    'The report records compiled-entry SHA-256 per page. Resource acquisition is not a claim about native audio output or visual fidelity.',
  ],
};

await mkdir(output, { recursive: true });
await writeFile(path.join(output, 'verification.json'), `${JSON.stringify(report, null, 2)}\n`);

let browser;
let activePage = null;
let activeLabel = null;
let expectedExtensionPath = null;
let cancellationInProgress = false;
const contexts = [];
async function bounded(promise, label, milliseconds = 45000) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), milliseconds); })]); }
  finally { clearTimeout(timer); }
}

function pathname(value) {
  try { return new URL(value).pathname; } catch { return value; }
}

function isCombatExtension(value) { return combatExtension.test(pathname(value)); }

function diagnostics(page, label) {
  page.on('pageerror', error => report.errors.page.push({ label, message: error.stack ?? error.message }));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const item = { label, message: message.text(), path: pathname(message.location().url) };
    if (expectedExtensionPath && (item.path === expectedExtensionPath || item.message.includes(expectedExtensionPath)) && /503/.test(item.message)) report.expectedSyntheticConsole.push(item);
    else report.errors.console.push(item);
  });
  page.on('requestfailed', request => {
    const item = { label, path: pathname(request.url()), error: request.failure()?.errorText ?? 'unknown', type: request.resourceType() };
    if (item.type === 'media' && /^\/assets\/audio\/(?:(?:menu|battle|shot)|native\/[a-f0-9]{16})\.ogg$/.test(item.path) && item.error === 'net::ERR_ABORTED') report.expectedAudioAborts.push(item);
    else if (cancellationInProgress && expectedExtensionPath && item.path === expectedExtensionPath && item.error === 'net::ERR_ABORTED') report.expectedCanceledExtensionRequests.push(item);
    else report.errors.requests.push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { label, path: pathname(response.url()), status: response.status() };
    if (isCombatExtension(response.url()) && response.status() === 503) {
      expectedExtensionPath = item.path;
      report.expectedSyntheticFailures.push(item);
    } else report.errors.http.push(item);
  });
}

async function makePage(viewport, label) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height }, hasTouch: viewport.touch, isMobile: viewport.touch,
  });
  contexts.push(context);
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: profileKey, value: profile });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const requests = [];
  const successful = [];
  page.on('request', request => requests.push(pathname(request.url())));
  page.on('response', response => { if (response.ok()) successful.push(pathname(response.url())); });
  diagnostics(page, label);
  activePage = page;
  activeLabel = label;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible' });
  const bootPaths = requests.filter(item => item.startsWith(cannonPrefix) || item.startsWith(windowPrefix));
  assert.deepEqual(bootPaths, [], `${label}: no Penny cannon resource is requested before Play`);
  const rawProfile = await page.evaluate(key => localStorage.getItem(key), profileKey);
  const bootProfile = JSON.parse(rawProfile);
  assert.equal(bootProfile.selected, 'penny', `${label}: Penny selected by boot fixture`);
  assert.equal(bootProfile.sound, false, `${label}: sound disabled by boot fixture`);
  assert.equal(bootProfile.music, false, `${label}: music disabled by boot fixture`);
  const bundle = await assertCompiledEntry(page);
  report.bundleChecks.push({ label, viewport: viewport.id, ...bundle });
  return { context, page, requests, successful, profileAtBoot: rawProfile };
}

async function activate(locator, touch) {
  await locator.waitFor({ state: 'visible' });
  if (touch) await locator.tap(); else await locator.click();
}

async function play(page, touch) {
  await activate(page.locator('.native-home [data-action="play"]').first(), touch);
}

async function assertSuccessfulArena(page, successful, requests, viewport, label) {
  await page.locator('.match-screen').waitFor({ state: 'visible', timeout: 90000 });
  const extensionPaths = requests.filter(item => isCombatExtension(item));
  assert.ok(extensionPaths.length >= 1, `${label}: Play requests the Penny combat extension JSON`);
  expectedExtensionPath ??= extensionPaths[0];
  assert.ok(successful.includes(expectedExtensionPath), `${label}: Penny combat extension eventually returns successfully`);
  assert.ok(successful.includes(`${cannonPrefix}/model/penny-cannon.glb`), `${label}: cannon model returns successfully before arena entry`);
  for (const manifest of ['standalone-actor-manifest.json', 'native-animation-manifest.json', 'native-material-manifest.json']) {
    assert.ok(successful.includes(`${cannonPrefix}_runtime/${manifest}`), `${label}: ${manifest} returns successfully`);
  }
  const audio = successful.filter(item => item.startsWith(`${cannonPrefix}/audio/`) && item.endsWith('.ogg'));
  assert.ok(audio.length >= 2, `${label}: cannon spawn and firing audio resources return successfully`);
  assert.ok(successful.some(item => effectGraphPaths.includes(item)), `${label}: windowed cannon combat effect graph returns successfully`);
  const bundle = await assertCompiledEntry(page);
  const expectedBundle = report.bundleChecks.find(item => item.label === label);
  assert.deepEqual(bundle, (({ label: _label, viewport: _viewport, ...identity }) => identity)(expectedBundle), `${label}: compiled entry identity stays stable after loading`);
  report.cases.push({
    label, viewport, status: 'passed',
    prePlayCannonRequests: 0, arenaVisible: true, extensionRequests: extensionPaths.length,
    extensionPath: expectedExtensionPath,
    acquired: {
      combatExtension: true, model: `${cannonPrefix}/model/penny-cannon.glb`,
      runtimeManifests: ['standalone-actor-manifest.json', 'native-animation-manifest.json', 'native-material-manifest.json'],
      combatEffectGraph: successful.find(item => effectGraphPaths.includes(item)), audio,
    },
  });
}

async function runRecoveryAndArena(viewport) {
  const label = `${viewport.id}-extension-503-retry-arena`;
  const { page, requests, successful, profileAtBoot } = await makePage(viewport, label);
  try {
    let faultPath;
    await page.route('**/assets/native/penny_cannon_combat/combat.*.json', async route => {
      faultPath = pathname(route.request().url());
      expectedExtensionPath = faultPath;
      await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Synthetic Penny combat extension outage', headers: { 'cache-control': 'no-store' } });
    }, { times: 1 });
    await play(page, viewport.touch);
    await page.locator('.native-notice').waitFor({ state: 'visible' });
    assert.ok(faultPath && isCombatExtension(faultPath), `${label}: injected 503 targets the combat extension JSON`);
    assert.equal(requests.filter(item => item === faultPath).length, 1, `${label}: first acquisition attempt was singular`);
    await activate(page.locator('.native-notice [data-action="close"]').first(), viewport.touch);
    await page.locator('.native-notice').waitFor({ state: 'detached' });
    await play(page, viewport.touch);
    await assertSuccessfulArena(page, successful, requests, viewport, label);
    assert.equal(requests.filter(item => item === faultPath).length, 2, `${label}: Play retry requests the extension once more`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileAtBoot, `${label}: recovery and arena entry preserve profile bytes`);
  } finally {
    await page.close().catch(() => {});
  }
}

async function runCancellation(viewport) {
  const label = `${viewport.id}-held-extension-cancel`;
  const { page, requests, profileAtBoot } = await makePage(viewport, label);
  let release;
  try {
    let reached;
    const held = new Promise(resolve => { release = resolve; });
    const requestReached = new Promise(resolve => { reached = resolve; });
    await page.route('**/assets/native/penny_cannon_combat/combat.*.json', async route => {
      expectedExtensionPath = pathname(route.request().url());
      reached();
      await held;
      await route.continue();
    }, { times: 1 });
    await play(page, viewport.touch);
    const loadingAction = page.locator('.asset-loading [data-action="cancel-load"]');
    const supported = await loadingAction.isVisible().catch(() => false);
    report.cases.push({ label, viewport, status: supported ? 'pending' : 'skipped', cancellationUiSupported: supported });
    if (!supported) {
      report.cases.at(-1).reason = 'The current visible arena-loading shell did not expose its Back action.';
      return;
    }
    await bounded(requestReached, 'held cannon extension request');
    assert.ok(expectedExtensionPath && isCombatExtension(expectedExtensionPath), `${label}: held response is the Penny combat extension JSON`);
    assert.equal(requests.filter(item => item === expectedExtensionPath).length, 1, `${label}: one extension request is held`);
    cancellationInProgress = true;
    await activate(loadingAction, viewport.touch);
    await page.locator('.asset-loading').waitFor({ state: 'detached' });
    await page.locator('.native-home').waitFor({ state: 'visible' });
    const lateResponse = page.waitForResponse(response => pathname(response.url()) === expectedExtensionPath && response.status() === 200);
    const sharedBodies = Promise.all([`${cannonPrefix}/model/penny-cannon.glb`, ...texturePaths].map(async path => {
      const response = await page.waitForResponse(response => pathname(response.url()) === path && response.ok());
      const error = await response.finished();
      assert.equal(error, null, `${label}: shared response body completed: ${path}`);
    }));
    release();
    await lateResponse;
    await sharedBodies;
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('.match-screen').count(), 0, `${label}: late completion does not enter the arena`);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileAtBoot, `${label}: canceled acquisition preserves profile bytes`);
    report.cases.at(-1).status = 'passed';
    Object.assign(report.cases.at(-1), { heldExtensionResponse: true, canceledBeforeCompletion: true, sharedModelAndMaterialBodiesCompleted: true, settlingObservationMs: 1000, noArenaObservedAfterLateResponses: true, profilePreserved: true });
  } finally {
    try { release?.(); } catch {}
    cancellationInProgress = false;
    await page.close().catch(() => {});
  }
}

try {
  browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=default'] });
  for (const viewport of viewports) await runRecoveryAndArena(viewport);
  await runCancellation(viewports[0]);
  for (const aborted of report.expectedAudioAborts) {
    const response = await fetch(new URL(aborted.path, url));
    assert.equal(response.status, 200, 'route-aborted media resource is available');
    const actual = Buffer.from(await response.arrayBuffer());
    const expected = await readFile(path.join(WEB_DIR, 'public', aborted.path));
    const sha = bytes => createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha(actual), sha(expected), 'route-aborted media retains its original public bytes');
    aborted.verifiedSha256 = sha(actual);
  }
  assert.deepEqual(report.errors.page, [], 'no uncaught page errors');
  assert.deepEqual(report.errors.console, [], 'no unexpected console errors');
  assert.deepEqual(report.errors.requests, [], 'no unexpected failed requests');
  assert.deepEqual(report.errors.http, [], 'no unexpected HTTP errors');
  assert.equal(report.expectedSyntheticFailures.length, viewports.length, 'one expected combat extension 503 per viewport');
  assert.equal(report.cases.filter(item => item.label.includes('extension-503-retry-arena')).length, viewports.length);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  report.failedCase = activeLabel;
  process.exitCode = 1;
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  if (browser) await browser.close();
  report.runnerSha256 = createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex');
  await writeFile(path.join(output, 'verification.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}
