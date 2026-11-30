import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const BASE_URL = process.env.BRAWL_URL;
const EXPECTED_BUNDLE_SHA = process.env.BRAWL_EXPECTED_BUNDLE_SHA;
const SOURCE_SNAPSHOT_PATH = process.env.BRAWL_SOURCE_SNAPSHOT;
const SOURCE_SNAPSHOT_ROOT = process.env.BRAWL_SOURCE_SNAPSHOT_ROOT;
const OUTPUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'research/verification/profile-actor-layer-compiled-20261129'));
const VIEWPORTS = [[1600, 900], [1920, 900], [844, 390]];
const EXPECTED_AUDIO_ABORT_PATHS = new Set([
  '/assets/audio/menu.ogg',
  '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg',
]);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const report = {
  status: 'running', url: BASE_URL ?? null, expectedBundleSha256: EXPECTED_BUNDLE_SHA ?? null,
  viewportPath: VIEWPORTS, lifecycle: [], pageErrors: [], consoleErrors: [], httpErrors: [],
  failedRequests: [], expectedMediaAborts: [], localStorageBeforeAfter: null,
  sourceSnapshot: null,
  sourceClaims: ['Compiled bundle UI integration only; no __brawl access, DEV module import, or source-route fixture.'],
};

await mkdir(OUTPUT, { recursive: true });
const runnerPath = fileURLToPath(import.meta.url);
report.runner = { path: path.relative(ROOT, runnerPath).replaceAll('\\', '/'), sha256: sha256(await readFile(runnerPath)) };

function requireEnv(name, value) {
  assert.ok(value, `${name} is required`);
  return value;
}

async function pinBundle(url, expectedSha) {
  const response = await fetch(url);
  assert.ok(response.ok, `Compiled root returned HTTP ${response.status}`);
  const html = await response.text();
  const entries = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js(?:\?[^\"]*)?)"/g)].map(match => match[1]);
  assert.equal(entries.length, 1, `Expected one compiled JS entry, found ${entries.length}`);
  const entryUrl = new globalThis.URL(entries[0], url).href;
  const entryResponse = await fetch(entryUrl);
  assert.ok(entryResponse.ok, `Compiled entry returned HTTP ${entryResponse.status}`);
  const digest = sha256(Buffer.from(await entryResponse.arrayBuffer()));
  assert.equal(digest, expectedSha, 'Served compiled entry does not match the requested release pin');
  return { entryUrl, sha256: digest };
}

async function pinSourceSnapshot() {
  if (!SOURCE_SNAPSHOT_PATH) return null;
  assert.ok(SOURCE_SNAPSHOT_ROOT, 'BRAWL_SOURCE_SNAPSHOT_ROOT is required with BRAWL_SOURCE_SNAPSHOT');
  const raw = await readFile(SOURCE_SNAPSHOT_PATH);
  const snapshot = JSON.parse(raw.toString('utf8'));
  assert.ok(snapshot.sourceHashes && typeof snapshot.sourceHashes === 'object', 'Source snapshot has no sourceHashes map');
  const entries = Object.entries(snapshot.sourceHashes);
  for (const [relativePath, expected] of entries) {
    const actual = sha256(await readFile(path.join(SOURCE_SNAPSHOT_ROOT, relativePath)));
    assert.equal(actual, expected, `Source snapshot mismatch: ${relativePath}`);
  }
  return {
    path: path.resolve(SOURCE_SNAPSHOT_PATH), sha256: sha256(raw),
    baselineReceipt: snapshot.baselineReceipt ?? null,
    baselineReceiptSha256: snapshot.baselineReceiptSha256 ?? null,
    sourceFileCount: entries.length, allSourceHashesVerified: true,
  };
}

const base = requireEnv('BRAWL_URL', BASE_URL);
const expectedBundle = requireEnv('BRAWL_EXPECTED_BUNDLE_SHA', EXPECTED_BUNDLE_SHA);
assert.match(expectedBundle, /^[a-f0-9]{64}$/);
report.bundle = await pinBundle(base, expectedBundle);
report.sourceSnapshot = await pinSourceSnapshot();

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') report.consoleErrors.push({ text: message.text(), location: message.location() });
  });
  page.on('response', response => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) report.httpErrors.push({ status: response.status(), url: response.url() });
  });
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText ?? 'unknown';
    const requestUrl = new globalThis.URL(request.url());
    const expectedMediaAbort = failure === 'net::ERR_ABORTED'
      && request.resourceType() === 'media'
      && EXPECTED_AUDIO_ABORT_PATHS.has(requestUrl.pathname);
    const record = { url: request.url(), resourceType: request.resourceType(), failure };
    if (expectedMediaAbort) report.expectedMediaAborts.push(record);
    else report.failedRequests.push(record);
  });

  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.native-home');
  report.browser = await page.evaluate(() => ({
    viewport: [innerWidth, innerHeight], maxTouchPoints: navigator.maxTouchPoints,
    coarsePointer: matchMedia('(pointer: coarse)').matches,
  }));
  assert.ok(report.browser.maxTouchPoints > 0, 'Compiled lifecycle context must expose touch input');

  const profileStorageBefore = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
  const openProfile = async () => {
    await page.locator('.native-home [data-action="profile"]').first().click();
    await page.waitForFunction(() => {
      const dialog = document.querySelector('dialog.native-profile[open]');
      const canvas = document.querySelector('#game');
      return !!dialog && !!canvas?.parentElement?.matches('foreignObject[data-profile-actor]');
    });
  };

  const inspect = async (width, height, phase) => {
    const observation = await page.evaluate(() => {
      const dialog = document.querySelector('dialog.native-profile[open]');
      const canvas = document.querySelector('#game');
      const layer = canvas?.parentElement;
      const area = dialog?.querySelector('[data-native-path="popup_profile/battle_card/hero_item/hero_area"]');
      const placeholder = dialog?.querySelector('[data-native-path="popup_profile/battle_card/hero_item/hero_area/hero_ph"]');
      const rectData = element => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return [rect.left, rect.top, rect.width, rect.height];
      };
      let anchor = placeholder ?? null;
      while (anchor && area && anchor.parentElement !== area) anchor = anchor.parentElement;
      const ctm = layer instanceof SVGGraphicsElement ? layer.getScreenCTM() : null;
      return {
        viewport: [innerWidth, innerHeight],
        openProfile: !!dialog,
        canvas: canvas ? {
          parentTag: layer?.tagName ?? null,
          parentIsProfileLayer: layer?.matches('foreignObject[data-profile-actor]') ?? false,
          client: [canvas.clientWidth, canvas.clientHeight],
          attributes: [canvas.width, canvas.height],
          rect: rectData(canvas),
          computedPosition: getComputedStyle(canvas).position,
          computedClipPath: getComputedStyle(canvas).clipPath,
          computedTransform: getComputedStyle(canvas).transform,
        } : null,
        areaFound: !!area,
        placeholderFound: !!placeholder,
        anchorFound: !!anchor,
        anchorImmediatelyPrecedesLayer: !!anchor && !!layer && anchor.nextElementSibling === layer,
        layer: layer ? {
          parentIsHeroArea: layer.parentElement === area,
          dimensions: [Number(layer.getAttribute('width')), Number(layer.getAttribute('height'))],
          rect: rectData(layer),
          transform: layer.getAttribute('transform'),
          childElementCount: layer.childElementCount,
          screenCTM: ctm ? [ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f] : null,
        } : null,
        totalProfileActorLayers: document.querySelectorAll('foreignObject[data-profile-actor]').length,
      };
    });
    assert.deepEqual(observation.viewport, [width, height]);
    assert.equal(observation.openProfile, true);
    assert.equal(observation.canvas?.parentTag?.toLowerCase(), 'foreignobject');
    assert.equal(observation.canvas?.parentIsProfileLayer, true);
    assert.deepEqual(observation.canvas?.client, [width, height]);
    assert.deepEqual(observation.canvas?.attributes, [width, height]);
    assert.equal(observation.areaFound, true);
    assert.equal(observation.placeholderFound, true);
    assert.equal(observation.anchorFound, true);
    assert.equal(observation.anchorImmediatelyPrecedesLayer, true, 'Actor foreignObject must immediately follow hero_ph wrapper under hero_area');
    assert.equal(observation.layer?.parentIsHeroArea, true);
    assert.deepEqual(observation.layer?.dimensions, [width, height]);
    assert.equal(observation.layer?.childElementCount, 1);
    assert.equal(observation.totalProfileActorLayers, 1);
    const rectExpected = [0, 0, width, height];
    for (const rect of [observation.canvas?.rect, observation.layer?.rect]) {
      assert.ok(rect, 'Canvas and foreignObject physical rectangles must be measurable');
      rect.forEach((value, index) => assert.ok(Math.abs(value - rectExpected[index]) < 0.001,
        `${width}x${height} ${phase}: physical rect ${rect} differs from ${rectExpected}`));
    }
    assert.ok(observation.layer?.screenCTM);
    [1, 0, 0, 1, 0, 0].forEach((value, index) => assert.ok(Math.abs(observation.layer.screenCTM[index] - value) < 0.001,
      `${width}x${height} ${phase}: foreignObject CTM ${observation.layer?.screenCTM} is not identity`));
    report.lifecycle.push({ phase, ...observation });
    return observation;
  };

  await openProfile();
  await inspect(1600, 900, 'initial');
  for (const [width, height] of VIEWPORTS.slice(1)) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(({ width, height }) => {
      const canvas = document.querySelector('#game');
      const layer = canvas?.parentElement;
      return innerWidth === width && innerHeight === height
        && layer?.matches('foreignObject[data-profile-actor]')
        && Number(layer.getAttribute('width')) === width
        && Number(layer.getAttribute('height')) === height
        && canvas.clientWidth === width && canvas.clientHeight === height;
    }, { width, height });
    await page.waitForTimeout(80);
    await inspect(width, height, 'resized');
    if (width === 844) await page.screenshot({ path: path.join(OUTPUT, 'profile-844x390.png') });
  }

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog.native-profile[open]')
    && document.querySelector('#game')?.parentElement === document.body);
  const closed = await page.evaluate(() => {
    const canvas = document.querySelector('#game');
    const rect = canvas?.getBoundingClientRect();
    return {
      canvasParentIsBody: canvas?.parentElement === document.body,
      actorLayerCount: document.querySelectorAll('foreignObject[data-profile-actor]').length,
      profileDialogCount: document.querySelectorAll('dialog.native-profile[open]').length,
      canvasRect: rect ? [rect.left, rect.top, rect.width, rect.height] : null,
      position: canvas ? getComputedStyle(canvas).position : null,
      clipPath: canvas ? getComputedStyle(canvas).clipPath : null,
      transform: canvas ? getComputedStyle(canvas).transform : null,
    };
  });
  assert.equal(closed.canvasParentIsBody, true);
  assert.equal(closed.actorLayerCount, 0);
  assert.equal(closed.profileDialogCount, 0);
  assert.deepEqual(closed.canvasRect, [0, 0, 844, 390]);
  assert.equal(closed.position, 'fixed');
  assert.equal(closed.clipPath, 'none');
  assert.equal(closed.transform, 'none');
  report.lifecycle.push({ phase: 'closed-before-reopen', ...closed });

  await openProfile();
  const reopened = await inspect(844, 390, 'reopened-after-close');
  await page.screenshot({ path: path.join(OUTPUT, 'profile-reopened-844x390.png') });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog.native-profile[open]')
    && document.querySelector('#game')?.parentElement === document.body);
  report.lifecycle.push({ phase: 'closed-after-reopen', canvasParentIsBody: await page.locator('body>#game').count() === 1 });

  const profileStorageAfter = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
  assert.equal(profileStorageAfter, profileStorageBefore, 'Opening/closing profile must not mutate the synthetic local profile');
  report.localStorageBeforeAfter = { unchanged: true, sha256: profileStorageBefore ? sha256(profileStorageBefore) : null };
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.consoleErrors, []);
  assert.deepEqual(report.httpErrors, []);
  assert.deepEqual(report.failedRequests, []);
  report.status = 'passed';
  await page.close();
} catch (error) {
  report.status = 'failed';
  report.error = error instanceof Error ? `${error.name}: ${error.stack ?? error.message}` : String(error);
  throw error;
} finally {
  await browser.close();
  await writeFile(path.join(OUTPUT, 'verification.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ status: report.status, output: OUTPUT, bundle: report.bundle, runner: report.runner }));
}
