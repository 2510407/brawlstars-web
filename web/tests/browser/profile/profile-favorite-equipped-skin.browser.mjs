import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const mode = process.env.BRAWL_MODE ?? 'dev';
assert.ok(mode === 'dev' || mode === 'compiled', 'BRAWL_MODE must be dev or compiled');
const base = mode === 'compiled'
  ? (process.env.BRAWL_URL ?? 'http://127.0.0.1:5173')
  : (process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173');
const output = process.env.BRAWL_OUTPUT_DIR
  ? resolve(process.env.BRAWL_OUTPUT_DIR)
  : fileURLToPath(new URL(mode === 'compiled'
    ? '../../research/verification/profile-collection-a6bfb8878cd5/equipped-favorite/'
    : '../../research/verification/profile-favorite-equipped-skin-20261129/', new URL("../../", import.meta.url)));
const expectedBundleSha = process.env.BRAWL_EXPECTED_BUNDLE_SHA ?? null;
const profileKey = 'brawlstars.dev.profile.v1';
const skinName = 'BullGuyFootbull';
const packagePath = '/assets/native/skin_actor_batches/c25b06ec584ef3942231fe533909bc66a86a381ef46f5c9c7d8c003ce2210843/actors/BullGuyFootbull/package.json';
const localProfile = {
  version: 1,
  name: 'Favorite Skin Cold Load',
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
  favorite: 'bull',
  skinPossession: {
    sourceBuild: { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88' },
    ownedSkinNames: [skinName],
  },
  skinPreferences: { selectedSkinByBrawler: { bull: skinName } },
};

const report = {
  schemaVersion: 1,
  status: 'running',
  mode,
  appUrl: base,
  viewport: { width: 1600, height: 900 },
  cacheIsolation: 'New Chromium browser context, service workers blocked, and Chromium Network.setCacheDisabled enabled before first navigation.',
  profileStorageKey: profileKey,
  fixture: { favorite: 'bull', selected: 'shelly', equippedSkin: skinName, syntheticOwnership: true },
  sourceIdentity: {},
  bundle: null,
  servedDevMain: null,
  normalColdLoad: null,
  cancellation: null,
  expectedAudioAborts: [],
  unexpectedRequestFailures: [],
  httpFailures: [],
  pageErrors: [],
  consoleErrors: [],
  screenshots: [],
  errors: [],
  httpErrors: [],
  failedRequests: [],
};

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const webDir = fileURLToPath(new URL('../../../', import.meta.url));
const sourceRoot = process.env.BRAWL_SOURCE_ROOT ? resolve(process.env.BRAWL_SOURCE_ROOT) : resolve(webDir, 'src');
const sourcePaths = [
  'main.ts',
  'platform/profile/profile.ts',
  'platform/profile/skin-profile.ts',
  'platform/profile/equipped-skin.ts',
  'render/actors/skin-actor-packages.ts',
  'render/actors/skin-actors.ts',
  'render/core/renderer.ts',
  'ui/shell/app.ts',
  'ui/profile/native-profile.ts',
];
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });

function monitor(page, label) {
  page.on('pageerror', error => report.pageErrors.push({ label, error: error.stack ?? error.message }));
  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push({ label, text: message.text(), url: message.location().url });
  });
  page.on('response', response => {
    if (response.status() >= 400) {
      const row = { label, status: response.status(), path: new URL(response.url()).pathname };
      report.httpFailures.push(row);
      report.httpErrors.push(row);
    }
  });
  page.on('requestfailed', request => {
    const path = new URL(request.url()).pathname;
    const error = request.failure()?.errorText ?? 'unknown';
    const knownMenuMusic = path === '/assets/audio/menu.ogg' || path === '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg';
    if (knownMenuMusic && request.resourceType() === 'media' && error === 'net::ERR_ABORTED')
      report.expectedAudioAborts.push({ label, path, resourceType: request.resourceType(), error });
    else {
      const row = { label, path, resourceType: request.resourceType(), error };
      report.unexpectedRequestFailures.push(row);
      report.failedRequests.push(row);
    }
  });
}

async function makePage(label) {
  const context = await browser.newContext({ viewport: report.viewport, serviceWorkers: 'block' });
  const page = await context.newPage();
  const skinRequests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/assets/native/skin_actor_batches/c25b06ec584ef3942231fe533909bc66a86a381ef46f5c9c7d8c003ce2210843/'))
      skinRequests.push(url.pathname);
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.addInitScript(({ key, profile }) => localStorage.setItem(key, JSON.stringify(profile)), { key: profileKey, profile: localProfile });
  monitor(page, label);
  return { context, page, skinRequests };
}

async function recordDevMain(page) {
  const url = new URL('/src/main.ts', base).href;
  const response = await page.request.get(url);
  assert.equal(response.status(), 200, `DEV main module returned HTTP ${response.status()}`);
  const body = await response.body();
  report.servedDevMain = { url: new URL(url).pathname, status: response.status(), bytes: body.length, sha256: sha256(body) };
}

async function recordCompiledBundle(page) {
  assert.ok(expectedBundleSha && /^[a-f0-9]{64}$/.test(expectedBundleSha), 'BRAWL_EXPECTED_BUNDLE_SHA must be a lowercase SHA-256 in compiled mode');
  const htmlResponse = await page.request.get(base);
  assert.equal(htmlResponse.status(), 200, `Compiled HTML returned HTTP ${htmlResponse.status()}`);
  const html = await htmlResponse.text();
  const entries = [...html.matchAll(/<script\b[^>]*\bsrc="([^"?]+\.js(?:\?[^"]*)?)"/g)].map(match => match[1]);
  assert.equal(entries.length, 1, `Expected one compiled JS entry, got ${entries.length}`);
  const entryUrl = new URL(entries[0], base).href;
  const response = await page.request.get(entryUrl);
  assert.equal(response.status(), 200, `Compiled entry returned HTTP ${response.status()}`);
  const body = await response.body();
  report.bundle = { path: new URL(entryUrl).pathname, sha256: sha256(body), bytes: body.length };
  assert.equal(report.bundle.sha256, expectedBundleSha, 'Served compiled entry does not match BRAWL_EXPECTED_BUNDLE_SHA');
}

async function seedAndBoot(page, label) {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible', timeout: 60000 });
  if (mode === 'dev') await page.waitForFunction(() => !!window.__brawl?.renderer && !!window.__brawl?.store, null, { timeout: 60000 });
  const boot = await page.evaluate(({ key, inspectDev }) => {
    const stored = JSON.parse(localStorage.getItem(key));
    const diagnostics = inspectDev ? window.__brawl : null;
    return {
      seeded: { favorite: stored.favorite, selected: stored.selected, equippedSkin: stored.skinPreferences?.selectedSkinByBrawler?.bull },
      favorite: diagnostics?.store.value.favorite ?? stored.favorite,
      selected: diagnostics?.store.value.selected ?? stored.selected,
      screen: diagnostics?.screen ?? 'compiled-ui',
      bullSkinPrepared: diagnostics ? diagnostics.renderer.skinActors.has('bull') : null,
      presentationActor: diagnostics?.diagnostics.presentationActor ?? 'not exposed in compiled bundle',
    };
  }, { key: profileKey, inspectDev: mode === 'dev' });
  assert.equal(boot.seeded.favorite, 'bull', `${label}: seeded favorite is Bull`);
  assert.equal(boot.seeded.selected, 'shelly', `${label}: seeded selected brawler is Shelly`);
  assert.equal(boot.seeded.equippedSkin, skinName, `${label}: seeded Bull skin is Footbull`);
  assert.equal(boot.favorite, 'bull');
  assert.equal(boot.selected, 'shelly');
  if (mode === 'dev') {
    assert.equal(boot.bullSkinPrepared, false, 'Bull skin is not already prepared before opening Profile on a cold page');
    assert.equal(boot.presentationActor, 'shelly', 'lobby presentation remains the selected Shelly');
  }
  return boot;
}

async function openProfile(page, label) {
  await page.locator('.native-home [data-action="profile"]').first().click();
  await page.locator('.native-profile').waitFor({ state: 'visible', timeout: 60000 });
  if (mode === 'dev') await page.waitForFunction(() => window.__brawl?.diagnostics.resultActors?.[0]?.sourceActorId === 'BullGuyFootbull', null, { timeout: 60000 });
  else await page.waitForFunction(() => {
    const canvas = document.querySelector('.native-profile foreignObject[data-profile-actor]>#game');
    return !!canvas && canvas.clientWidth > 0 && canvas.clientHeight > 0;
  }, null, { timeout: 60000 });
  const state = await page.evaluate(inspectDev => {
    const stored = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1'));
    const actor = inspectDev ? window.__brawl : null;
    return {
      favorite: actor?.store.value.favorite ?? stored.favorite,
      selected: actor?.store.value.selected ?? stored.selected,
      storedEquippedSkin: stored.skinPreferences?.selectedSkinByBrawler?.bull,
      favoriteLabel: document.querySelector('.native-profile [data-native-path="popup_profile/button_favorite_brawler/txt"]')?.textContent?.trim(),
      resultActors: actor?.diagnostics.resultActors ?? null,
      skinActorLoaded: actor?.renderer.skinActors.get('bull')?.id ?? 'identity hidden in compiled bundle',
      actorCanvas: (() => {
        const canvas = document.querySelector('.native-profile foreignObject[data-profile-actor]>#game');
        const rect = canvas?.getBoundingClientRect();
        return { present: !!canvas, width: canvas?.clientWidth ?? 0, height: canvas?.clientHeight ?? 0, rect: rect ? [rect.x, rect.y, rect.width, rect.height] : null };
      })(),
    };
  }, mode === 'dev');
  assert.equal(state.favorite, 'bull', `${label}: favorite remains Bull`);
  assert.equal(state.selected, 'shelly', `${label}: selection remains Shelly`);
  assert.equal(state.storedEquippedSkin, skinName, `${label}: equipped skin preference remains unchanged`);
  assert.equal(state.favoriteLabel, 'BULL', `${label}: profile card still names favorite Bull`);
  assert.ok(state.actorCanvas.present && state.actorCanvas.width > 0 && state.actorCanvas.height > 0, `${label}: Profile has an attached actor canvas`);
  if (mode === 'dev') {
    assert.deepEqual(state.resultActors.map(actor => ({ id: actor.id, sourceActorId: actor.sourceActorId })), [{ id: 'bull', sourceActorId: 'BullGuyFootbull' }]);
    assert.equal(state.skinActorLoaded, skinName, `${label}: equipped skin actor library is attached to Bull`);
  } else {
    assert.equal(state.resultActors, null, 'compiled actor source identity is not exposed');
  }
  return state;
}

try {
  const sourcePathsMap = {};
  for (const name of sourcePaths) sourcePathsMap[name] = sha256(await readFile(resolve(sourceRoot, name)));
  report.sourceIdentity = sourcePathsMap;

  const cold = await makePage('normal-cold-load');
  try {
    if (mode === 'compiled') await recordCompiledBundle(cold.page);
    const boot = await seedAndBoot(cold.page, 'normal cold load');
    if (mode === 'dev') await recordDevMain(cold.page);
    assert.deepEqual(cold.skinRequests, [], 'cold boot does not request the Bull skin actor package before Profile opens');
    const requestsBeforeProfile = [...cold.skinRequests];
    const state = await openProfile(cold.page, 'normal cold load');
    assert.ok(cold.skinRequests.includes(packagePath), 'cold Profile request fetched the BullGuyFootbull actor package');
    assert.ok(cold.skinRequests.length > requestsBeforeProfile.length, 'Profile opening requests Bull skin actor assets lazily');
    await cold.page.screenshot({ path: resolve(output, 'favorite-bull-equipped-footbull.png') });
    report.screenshots.push('favorite-bull-equipped-footbull.png');
    report.normalColdLoad = { boot, skinRequestsBeforeProfile: requestsBeforeProfile, actorRequests: cold.skinRequests, profile: state, cacheDisabled: true };
  } finally { await cold.context.close(); }

  const cancellation = await makePage('cancelled-cold-load');
  try {
    const boot = await seedAndBoot(cancellation.page, 'cancelled cold load');
    let signalRoute;
    let releaseRoute;
    const routeArrived = new Promise(resolvePromise => { signalRoute = resolvePromise; });
    const routeReleased = new Promise(resolvePromise => { releaseRoute = resolvePromise; });
    await cancellation.page.route(`**${packagePath}`, async route => {
      signalRoute();
      await routeReleased;
      await route.continue();
    });
    await cancellation.page.locator('.native-home [data-action="profile"]').first().click();
    await routeArrived;
    await cancellation.page.locator('.asset-loading [data-action="cancel-load"]').click();
    await cancellation.page.locator('.asset-loading').waitFor({ state: 'hidden' });
    const atCancel = await cancellation.page.evaluate(inspectDev => {
      const stored = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1'));
      const actor = inspectDev ? window.__brawl : null;
      return {
        favorite: actor?.store.value.favorite ?? stored.favorite,
        selected: actor?.store.value.selected ?? stored.selected,
        screen: actor?.screen ?? 'compiled-ui',
        profileVisible: !!document.querySelector('.native-profile[open]'),
        bullSkinPrepared: actor ? actor.renderer.skinActors.has('bull') : null,
        canvasAtBody: document.querySelector('#game')?.parentElement === document.body,
      };
    }, mode === 'dev');
    assert.equal(atCancel.favorite, 'bull');
    assert.equal(atCancel.selected, 'shelly');
    assert.equal(atCancel.profileVisible, false, 'cancelled request does not show Profile early');
    releaseRoute();
    await cancellation.page.waitForResponse(response => new URL(response.url()).pathname === packagePath && response.status() === 200, { timeout: 60000 });
    await cancellation.page.waitForTimeout(1000);
    const afterStale = await cancellation.page.evaluate(inspectDev => {
      const stored = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1'));
      const actor = inspectDev ? window.__brawl : null;
      return {
        screen: actor?.screen ?? 'compiled-ui',
        profileVisible: !!document.querySelector('.native-profile[open]'),
        favorite: actor?.store.value.favorite ?? stored.favorite,
        selected: actor?.store.value.selected ?? stored.selected,
        bullSkinPrepared: actor ? actor.renderer.skinActors.has('bull') : null,
        resultActors: actor?.diagnostics.resultActors ?? null,
        canvasAtBody: document.querySelector('#game')?.parentElement === document.body,
      };
    }, mode === 'dev');
    assert.equal(afterStale.profileVisible, false, 'late package completion does not reopen cancelled Profile');
    assert.equal(afterStale.favorite, 'bull');
    assert.equal(afterStale.selected, 'shelly');
    if (mode === 'dev') {
      assert.equal(afterStale.bullSkinPrepared, false, 'stale skin load is not attached to renderer after cancellation');
      assert.deepEqual(afterStale.resultActors, []);
    } else assert.equal(afterStale.canvasAtBody, true, 'cancelled Profile leaves the canvas on the normal page');
    const recovery = await openProfile(cancellation.page, 're-open after cancellation');
    report.cancellation = { boot, atCancel, afterStale, recovery };
  } finally { await cancellation.context.close(); }

  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.httpFailures, []);
  assert.deepEqual(report.unexpectedRequestFailures, []);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.httpErrors, []);
  assert.deepEqual(report.failedRequests, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.stack ?? String(error);
  throw error;
} finally {
  report.runner = { path: 'web/tests/browser/profile/profile-favorite-equipped-skin.browser.mjs', sha256: sha256(await readFile(fileURLToPath(import.meta.url))) };
  await writeFile(resolve(output, 'verification.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify(report, null, 2));
}
