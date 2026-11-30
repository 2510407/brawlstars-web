import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const OUTPUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'research/native/android-target-observation/root-layout-queued-20261129/profile-web'));
const URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const SOURCE_ROOT = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const EXPECTED_BUNDLE_SHA = process.env.BRAWL_EXPECTED_BUNDLE_SHA;
const VIEWPORTS = [{ width: 1600, height: 900 }, { width: 1920, height: 900 }];
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const report = { status: 'running', url: URL, viewports: [], errors: [], failedResponses: [], nativeAndroidComparison: 'authored-geometry-only; no new native input' };

await mkdir(OUTPUT, { recursive: true });
const profileSourcePath = path.join(SOURCE_ROOT, 'ui/profile/native-profile.ts');
const profileDataPath = path.join(ROOT, 'web/public/assets/native/profile/ui.json');
const captureMetaPath = path.join(ROOT, 'research/native/android-target-observation/root-layout-queued-20261129/profile-open.json');
const dependencyPaths = ['ui/core/native-screens.ts', 'ui/core/native-header-layout.ts', 'ui/shell/app.ts', 'ui/profile/profile-scroll-layer.ts', 'style.css'];
report.dependencyHashes = Object.fromEntries(await Promise.all(dependencyPaths.map(async name =>
  [name, sha256(await readFile(path.join(SOURCE_ROOT, name)))])));
report.sourceRoot = SOURCE_ROOT;
if (EXPECTED_BUNDLE_SHA) {
  assert.match(EXPECTED_BUNDLE_SHA, /^[a-f0-9]{64}$/);
  const htmlResponse = await fetch(URL);
  assert.ok(htmlResponse.ok);
  const html = await htmlResponse.text();
  const entries = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"/g)].map(match => match[1]);
  assert.equal(entries.length, 1, 'Expected a single compiled entry');
  const entryUrl = new globalThis.URL(entries[0], URL).href;
  const entryResponse = await fetch(entryUrl);
  assert.ok(entryResponse.ok);
  const bundleSha256 = sha256(Buffer.from(await entryResponse.arrayBuffer()));
  assert.equal(bundleSha256, EXPECTED_BUNDLE_SHA, 'Served compiled bundle differs');
  report.compiledBundle = { entryUrl, sha256: bundleSha256 };
}
const profileImplementationPath = path.join(ROOT, 'research/native/profile-implementation-evidence.json');
const profileData = JSON.parse(await readFile(profileDataPath, 'utf8'));
const captureMeta = JSON.parse(await readFile(captureMetaPath, 'utf8'));
const profileImplementation = JSON.parse(await readFile(profileImplementationPath, 'utf8'));
const profileClip = profileData.clips[String(profileData.exports.popup_profile)];
const scrollSlot = profileClip.names.indexOf('scroll_area');
const scrollId = profileClip.children[scrollSlot];
const scrollPlacement = profileClip.frames[0].find(([index]) => index === scrollSlot);
const scrollMatrix = profileData.matrices[scrollPlacement[1]];
const scrollField = profileData.texts[String(scrollId)];
report.sourcePins = {
  nativeProfileModuleSha256: sha256(await readFile(profileSourcePath)),
  profileGraphSha256: sha256(await readFile(profileDataPath)),
  profileSourceSha256: profileData.source.sourceSha256,
  profileRoot: profileData.exports.popup_profile,
  nativeScrollGeometry: {
    rootId: profileData.exports.popup_profile,
    rootScreenOriginY: 288,
    scrollAreaId: scrollId,
    authoredMatrix: scrollMatrix,
    fieldRect: [scrollField.left, scrollField.top, scrollField.right, scrollField.bottom],
    authoredWorldTopLogical: 288 + scrollMatrix[5] + scrollField.top,
    profileImplementationEvidence: 'research/native/profile-implementation-evidence.json',
    nativePlacementFunction: 'libg.so RVA 0x93D260',
  },
  androidCapture: {
    path: captureMeta.path,
    sha256: captureMeta.sha256,
    observedUtc: captureMeta.observedUtc,
    installedApkSha256: captureMeta.installedApkSha256,
    viewport: [captureMeta.width, captureMeta.height],
    nativeHeaderObservation: 'Back/home controls are visible; the shared title area has no profile title text.',
    nativeConstructorSourceStatus: profileImplementation.runtimeParityVerified,
  },
};

const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(`${viewport.width}x${viewport.height}: ${error.message}`));
    page.on('response', response => {
      if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) report.failedResponses.push(`${viewport.width}x${viewport.height}: ${response.status()} ${response.url()}`);
    });
    const caseReport = { viewport, checks: [], screenshots: {} };
    report.viewports.push(caseReport);
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');
    await page.locator('.native-home [data-action=profile]').first().click();
    await page.waitForSelector('.native-profile');
    const pane = page.locator('.native-profile-scroll');
    await pane.waitFor();
    const maskBinding = await pane.evaluate(element => {
      const layer = element.closest('foreignObject[data-profile-scroll]');
      const maskGroup = layer?.closest('[mask]');
      const maskId = maskGroup?.getAttribute('mask')?.match(/#([^)]*)/)?.[1];
      const mask = maskId ? document.getElementById(maskId) : null;
      const referencedShapes = [...(mask?.querySelectorAll('use') ?? [])].map(use =>
        document.getElementById((use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '').replace(/^#/, '')));
      const matrix = layer?.getScreenCTM();
      return {
        sourceAnchor: layer?.previousElementSibling?.getAttribute('data-native-path'),
        masked: Boolean(mask && (mask.querySelector('image') || referencedShapes.some(shape => shape?.querySelector('image')))),
        matrix: matrix ? [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f] : null,
        scrollbarWidth: getComputedStyle(element).scrollbarWidth,
      };
    });
    assert.equal(maskBinding.sourceAnchor, 'popup_profile/scroll_area');
    assert.equal(maskBinding.masked, true, 'Profile statistics must inherit the authored raster mask');
    assert.equal(maskBinding.scrollbarWidth, 'none');
    assert.ok(maskBinding.matrix.every((value, index) => Math.abs(value - [1, 0, 0, 1, 0, 0][index]) < 0.001), 'HTML scroll placement must retain physical viewport coordinates');
    caseReport.maskBinding = maskBinding;

    const initialStored = await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY);
    const opening = await pane.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const scale = Number.parseFloat(getComputedStyle(element.closest('dialog')).getPropertyValue('--ui-scale'));
      const expand = document.querySelector('[data-action="profile-expand"]');
      const buttonRect = expand?.getBoundingClientRect();
      return {
        pane: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop },
        uiScale: scale,
        expand: buttonRect ? { top: buttonRect.top, bottom: buttonRect.bottom, left: buttonRect.left, right: buttonRect.right, width: buttonRect.width, height: buttonRect.height } : null,
        titleText: document.querySelector('[data-native-path="screen_header/title_txt"]')?.textContent?.trim() ?? '',
        backControlCount: document.querySelectorAll('[data-native-path="screen_header/button_back"]').length,
        homeControlCount: document.querySelectorAll('[data-native-path="screen_header/button_home"]').length,
        collapsedEmblems: document.querySelectorAll('.native-profile-emblem').length,
      };
    });
    assert.ok(opening.uiScale > 0, 'profile viewport scale is unresolved');
    assert.ok(Math.abs(opening.pane.top - 6 * opening.uiScale) < 0.5, `scroll pane should begin at authored source Y=6; got ${opening.pane.top}px`);
    assert.ok(Math.abs(opening.pane.bottom - viewport.height) < 0.75, `scroll pane should retain source-clipped bottom edge; got ${opening.pane.bottom}px`);
    assert.equal(opening.collapsedEmblems, 10);
    assert.ok(opening.expand && opening.expand.width > 0 && opening.expand.height > 0, 'collapsed Show More button is not visible');
    assert.ok(opening.expand.top >= opening.pane.top - 1 && opening.expand.bottom <= opening.pane.bottom + 1, 'Show More button is clipped by the profile pane');
    assert.equal(opening.titleText, '', 'native profile capture has an empty shared-header title');
    assert.equal(opening.backControlCount, 1);
    assert.equal(opening.homeControlCount, 1);
    caseReport.collapsed = opening;
    caseReport.checks.push('Authored scroll-area world top is preserved; Show More is fully visible; shared back/home remain and title is blank');
    caseReport.screenshots.collapsed = `profile-collapsed-${viewport.width}x${viewport.height}.png`;
    await page.screenshot({ path: path.join(OUTPUT, caseReport.screenshots.collapsed) });

    await page.locator('[data-action=profile-expand]').click();
    await page.waitForFunction(() => document.querySelectorAll('.native-profile-emblem').length === 111);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY), initialStored, 'expand must not change profile storage');
    caseReport.expandedEmblems = await page.locator('.native-profile-emblem').count();
    caseReport.checks.push('Show More expands to all source roster emblems without writing profile state');
    caseReport.screenshots.expanded = `profile-expanded-${viewport.width}x${viewport.height}.png`;
    await page.screenshot({ path: path.join(OUTPUT, caseReport.screenshots.expanded) });

    const paneRect = await pane.boundingBox();
    await page.mouse.move(paneRect.x + paneRect.width / 2, paneRect.y + Math.min(400, paneRect.height / 2));
    await page.mouse.wheel(0, 700);
    await page.waitForFunction(() => document.querySelector('.native-profile-scroll')?.scrollTop > 0);
    caseReport.scroll = await pane.evaluate(element => ({ top: element.scrollTop, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }));
    assert.ok(caseReport.scroll.top > 0, 'mouse-wheel gesture did not scroll the profile pane');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY), initialStored, 'scroll must not change profile storage');
    caseReport.checks.push('Native scroll area responds to a wheel gesture and preserves profile state');
    caseReport.screenshots.scrolled = `profile-scrolled-${viewport.width}x${viewport.height}.png`;
    await page.screenshot({ path: path.join(OUTPUT, caseReport.screenshots.scrolled) });

    await pane.evaluate(element => { element.scrollTop = 0; });
    await page.locator('[data-action=profile-expand]').click();
    await page.waitForFunction(() => document.querySelectorAll('.native-profile-emblem').length === 10);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY), initialStored, 'collapse must not change profile storage');

    const beforeFavorite = await page.evaluate(key => { const value = JSON.parse(localStorage.getItem(key)); return { favorite: value.favorite, selected: value.selected, name: value.name }; }, PROFILE_KEY);
    await page.locator('[data-action=profile-favorite]').click();
    await page.waitForSelector('.native-profile-favorites');
    await page.locator('[data-action=profile-favorite-select][data-value=colt]').click();
    await page.waitForSelector('.native-profile');
    const afterFavorite = await page.evaluate(key => { const value = JSON.parse(localStorage.getItem(key)); return { favorite: value.favorite, selected: value.selected, name: value.name }; }, PROFILE_KEY);
    assert.equal(afterFavorite.favorite, 'colt');
    assert.equal(afterFavorite.selected, beforeFavorite.selected);
    assert.equal(afterFavorite.name, beforeFavorite.name);
    caseReport.favorite = { before: beforeFavorite, after: afterFavorite };
    caseReport.checks.push('Favorite selection still updates only the local favorite');

    const favoriteStorage = await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY);
    await page.locator('[data-action=profile-name]').click();
    await page.locator('#player-name').fill('LayoutUser');
    await page.locator('[data-action=profile-name-next]').click();
    await page.locator('#player-name').fill('LayoutUser');
    await page.locator('[data-action=profile-name-next]').click();
    await page.locator('#player-name').fill('CONFIRM');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.native-profile');
    const afterRename = await page.evaluate(key => { const value = JSON.parse(localStorage.getItem(key)); return { favorite: value.favorite, selected: value.selected, name: value.name }; }, PROFILE_KEY);
    assert.equal(afterRename.name, 'LayoutUser');
    assert.equal(afterRename.favorite, 'colt');
    assert.equal(afterRename.selected, beforeFavorite.selected);
    assert.notEqual(await page.evaluate(key => localStorage.getItem(key), PROFILE_KEY), favoriteStorage);
    caseReport.rename = afterRename;
    caseReport.checks.push('Two-step rename confirmation still persists the synthetic test name without changing favorite or selected brawler');

    await page.screenshot({ path: path.join(OUTPUT, `profile-after-actions-${viewport.width}x${viewport.height}.png`) });
    assert.equal(await page.locator('.native-profile #game').count(), 1);
    await context.close();
  }
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  for (const name of dependencyPaths) assert.equal(sha256(await readFile(path.join(SOURCE_ROOT, name))), report.dependencyHashes[name], 'Profile dependency changed during the run: ' + name);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error.stack ?? error);
  throw error;
} finally {
  await writeFile(path.join(OUTPUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
  console.log(JSON.stringify(report));
}
