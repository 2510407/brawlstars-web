import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const OUTPUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'research/verification/no-visible-scrollbars-20261129'));
const SOURCE_ROOT = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const EXPECTED_BUNDLE_SHA = process.env.BRAWL_EXPECTED_BUNDLE_SHA ?? null;
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const EXPECTED_MEDIA_ABORT_PATHS = new Set([
  '/assets/audio/menu.ogg',
  '/assets/audio/battle.ogg',
  '/assets/native/background_thunderfrogs/frog_stars_menu_music_01.ogg',
]);
const viewport = { width: 1600, height: 900 };
const seededHistory = Array.from({ length: 15 }, (_, index) => ({
  brawler: 'shelly',
  date: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
  victory: index % 2 === 0,
  trophyChange: index % 2 === 0 ? 8 : -5,
  kills: index % 4,
  duration: 95 + index * 7,
  rank: 1,
  team: 0,
  mode: 'GemGrab',
  ranked: true,
}));
const profile = {
  version: 1, name: 'Scrollbar QA', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal',
  trophies: { shelly: 23 }, wins: 8, played: seededHistory.length,
  sound: false, music: false, volume: 0.35, soundVolume: 0, musicVolume: 0,
  history: seededHistory, favorite: 'shelly',
};
const report = {
  schemaVersion: 1,
  status: 'running',
  url: URL,
  viewport,
  testProfile: 'isolated synthetic profile; no persisted user data is read or changed',
  candidateBundleExpectedSha256: EXPECTED_BUNDLE_SHA,
  sourceRoot: SOURCE_ROOT,
  sourceHashes: {},
  checks: [],
  screenshots: {},
  diagnostics: { pageErrors: [], consoleErrors: [], expectedMediaAborts: [], requestFailures: [], httpErrors: [] },
};

await mkdir(OUTPUT, { recursive: true });
let browser;
let context;
let page;

function recordDiagnostics(target) {
  target.on('pageerror', error => report.diagnostics.pageErrors.push(error.stack ?? error.message));
  target.on('console', message => {
    if (message.type() !== 'error') return;
    const location = message.location().url;
    let mediaPath = '';
    try { mediaPath = new globalThis.URL(location).pathname; } catch {  }
    const text = message.text();
    if (EXPECTED_MEDIA_ABORT_PATHS.has(mediaPath) && /ERR_ABORTED/.test(text)) {
      report.diagnostics.expectedMediaAborts.push({ path: mediaPath, message: text, source: 'console' });
    } else report.diagnostics.consoleErrors.push(text);
  });
  target.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    let mediaPath = '';
    try { mediaPath = new globalThis.URL(item.url).pathname; } catch {  }
    if (request.resourceType() === 'media' && EXPECTED_MEDIA_ABORT_PATHS.has(mediaPath) && item.error === 'net::ERR_ABORTED') {
      report.diagnostics.expectedMediaAborts.push({ path: mediaPath, message: item.error, source: 'request' });
      return;
    }
    report.diagnostics.requestFailures.push(item);
  });
  target.on('response', response => {
    if (response.status() >= 400) report.diagnostics.httpErrors.push({ url: response.url(), status: response.status() });
  });
}

async function screenshot(name) {
  const relative = `${name}.png`;
  await page.screenshot({ path: path.join(OUTPUT, relative), fullPage: true });
  report.screenshots[name] = relative;
}

async function scrollbarStyle(locator, label) {
  const style = await locator.evaluate(element => ({
    overflowX: getComputedStyle(element).overflowX,
    overflowY: getComputedStyle(element).overflowY,
    scrollbarWidth: getComputedStyle(element).scrollbarWidth,
    webkitScrollbarDisplay: getComputedStyle(element, '::-webkit-scrollbar').display,
  }));
  assert.equal(style.scrollbarWidth, 'none', `${label}: CSS scrollbar-width is none`);
  assert.equal(style.webkitScrollbarDisplay, 'none', `${label}: WebKit scrollbar pseudo-element is hidden`);
  return style;
}

async function waitForScroll(locator, property, before, label) {
  await page.waitForFunction(({ selector, prop, initial }) => {
    const element = document.querySelector(selector);
    return !!element && element[prop] > initial + 1;
  }, { selector: await locator.evaluate(element => {
    if (element.id) return `#${CSS.escape(element.id)}`;
    const classes = [...element.classList];
    return `${element.tagName.toLowerCase()}${classes.map(name => `.${CSS.escape(name)}`).join('')}`;
  }), prop: property, initial: before });
  const after = await locator.evaluate((element, prop) => element[prop], property);
  assert.ok(after > before + 1, `${label}: ${property} advances`);
  return after;
}

async function viewportVisibleCard(collection) {
  const value = await collection.locator('.native-brawler-card:visible').evaluateAll(nodes => {
    const node = nodes.find(candidate => {
      const rect = candidate.getBoundingClientRect();
      return rect.left >= 220 && rect.right <= innerWidth - 40 && rect.top >= 8 && rect.bottom <= innerHeight - 8;
    });
    return node?.getAttribute('data-value') ?? null;
  });
  return value ? collection.locator(`.native-brawler-card[data-value="${value}"]`) : null;
}

try {
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport, hasTouch: true, isMobile: false });
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: PROFILE_KEY, value: profile });
  page = await context.newPage();
  page.setDefaultTimeout(30_000);
  recordDiagnostics(page);
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.locator('.native-home').waitFor({ state: 'visible' });
  const entry = await page.locator('script[type="module"][src]').evaluateAll(nodes =>
    nodes.map(node => node.getAttribute('src')).find(src => src && src.startsWith('/assets/') && !src.startsWith('/@vite/client'))
      ?? nodes.map(node => node.getAttribute('src')).find(src => src && !src.startsWith('/@vite/client')));
  assert.ok(entry, 'The app exposes a served module entry');
  const entryResponse = await page.request.get(new globalThis.URL(entry, URL).href);
  assert.equal(entryResponse.status(), 200, 'The served module entry returns HTTP 200');
  const bundleSha256 = createHash('sha256').update(await entryResponse.body()).digest('hex');
  report.bundle = { entry, sha256: bundleSha256, matchesExpectedSha256: EXPECTED_BUNDLE_SHA === null ? null : bundleSha256 === EXPECTED_BUNDLE_SHA };
  if (EXPECTED_BUNDLE_SHA !== null) assert.equal(bundleSha256, EXPECTED_BUNDLE_SHA, 'Served compiled bundle matches the pinned candidate SHA-256');
  for (const relative of ['ui/shell/app.ts', 'ui/profile/native-profile.ts', 'ui/core/native-screens.ts', 'style.css']) {
    const source = await readFile(path.join(SOURCE_ROOT, relative));
    report.sourceHashes[relative] = createHash('sha256').update(source).digest('hex');
  }
  report.homeActions = await page.locator('.native-home [data-action]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-action')));
  for (const action of ['brawlers', 'profile', 'shop', 'menu']) {
    assert.ok(report.homeActions.includes(action), `Home exposes the ${action} action`);
  }
  report.checks.push('Home actions for Collection, Profile, Shop and menu are present and accessible.');

  await page.locator('.native-home [data-action="brawlers"]').click();
  const collection = page.locator('.native-collection');
  await collection.waitFor({ state: 'visible' });
  const collectionArea = collection.locator('.native-collection-scroll');
  await collectionArea.waitFor({ state: 'visible' });
  const collectionDecorations = await collection.locator('.native-collection-scrollbar, [role="scrollbar"]').count();
  assert.equal(collectionDecorations, 0, 'Collection has no custom scrollbar DOM or scrollbar role');
  report.collectionStyle = await scrollbarStyle(collectionArea, 'Collection');
  const initialCollection = await collectionArea.evaluate(area => ({ left: area.scrollLeft, max: area.scrollWidth - area.clientWidth }));
  assert.ok(initialCollection.max > 10, 'Collection has horizontal overflow to exercise');
  await screenshot('collection-initial');

  const wheelPoint = await collectionArea.boundingBox();
  assert.ok(wheelPoint, 'Collection scroll area has visible bounds');
  await page.mouse.move(wheelPoint.x + wheelPoint.width * 0.62, wheelPoint.y + wheelPoint.height * 0.72);
  await page.mouse.wheel(0, 280);
  const afterWheel = await waitForScroll(collectionArea, 'scrollLeft', initialCollection.left, 'Collection wheel');
  assert.equal(await page.locator('.native-brawler-detail').count(), 0, 'Wheel does not open a brawler card');

  const card = await viewportVisibleCard(collection);
  assert.ok(card, 'A fully visible collection card is available for drag input');
  const cardBox = await card.boundingBox();
  assert.ok(cardBox, 'The chosen collection card has visible bounds');
  const dragStart = { x: cardBox.x + cardBox.width * 0.55, y: cardBox.y + cardBox.height * 0.5 };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  await page.mouse.move(dragStart.x - 190, dragStart.y, { steps: 8 });
  await page.mouse.up();
  const afterMouseDrag = await waitForScroll(collectionArea, 'scrollLeft', afterWheel, 'Collection mouse drag');
  assert.equal(await page.locator('.native-brawler-detail').count(), 0, 'Mouse drag does not open a brawler card');

  const touchBox = await collectionArea.boundingBox();
  assert.ok(touchBox);
  const touchY = touchBox.y + touchBox.height * 0.76;
  const touchX = touchBox.x + touchBox.width * 0.83;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX, y: touchY, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX - 220, y: touchY, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  const afterTouch = await waitForScroll(collectionArea, 'scrollLeft', afterMouseDrag, 'Collection CDP touch pan-x');
  assert.equal(await page.locator('.native-brawler-detail').count(), 0, 'Touch pan does not open a brawler card');
  await screenshot('collection-after-input');
  report.collectionInput = { initial: initialCollection, afterWheel, afterMouseDrag, afterTouch, customScrollbarNodes: collectionDecorations, cardActionCount: await collection.locator('.native-brawler-card[data-action="inspect-brawler"]').count() };
  report.checks.push('Collection hides native scrollbar chrome; wheel, mouse drag and CDP touch pan-x advance horizontal scrolling without activating a card.');

  const accessibleCard = await viewportVisibleCard(collection);
  assert.ok(accessibleCard, 'A fully visible card remains available for direct activation');
  await accessibleCard.click();
  await page.locator('.native-brawler-detail').waitFor({ state: 'visible' });
  assert.ok(await page.locator('.native-brawler-detail [data-action="close"], .native-brawler-detail [data-action="back"]').count(), 'Brawler detail retains an accessible close/back action');
  await page.keyboard.press('Escape');
  await collection.waitFor({ state: 'visible' });
  report.checks.push('Collection card click and return actions remain usable after hidden-scrollbar input.');
  await page.keyboard.press('Escape');
  await page.locator('.native-home').waitFor({ state: 'visible' });

  await page.locator('.native-home [data-action="profile"]').click();
  const profilePane = page.locator('.native-profile-scroll');
  await profilePane.waitFor({ state: 'visible' });
  report.profileStyle = await scrollbarStyle(profilePane, 'Profile');
  const expand = page.locator('.native-profile [data-action="profile-expand"]');
  if (await expand.count()) await expand.click();
  await page.waitForFunction(() => {
    const pane = document.querySelector('.native-profile-scroll');
    return !!pane && pane.scrollHeight > pane.clientHeight + 4;
  });
  const profileBefore = await profilePane.evaluate(pane => pane.scrollTop);
  const profileBox = await profilePane.boundingBox();
  assert.ok(profileBox);
  await page.mouse.move(profileBox.x + profileBox.width / 2, profileBox.y + profileBox.height / 2);
  await page.mouse.wheel(0, 320);
  const profileAfter = await waitForScroll(profilePane, 'scrollTop', profileBefore, 'Profile vertical wheel');
  await screenshot('profile-scrolled');
  report.profileWheel = { before: profileBefore, after: profileAfter };
  report.checks.push('Expanded Profile responds to vertical wheel input while both browser scrollbar styles stay hidden.');
  await page.keyboard.press('Escape');
  await page.locator('.native-home').waitFor({ state: 'visible' });

  await page.locator('.native-home [data-action="shop"]').click();
  const shop = page.locator('.native-shop');
  await shop.waitFor({ state: 'visible' });
  const currencyTab = shop.locator('[data-native-path="button_navi_shop"][data-action="shop-tab:Currencies"]');
  assert.equal(await currencyTab.count(), 1, 'Shop exposes one Currencies navigation tab action');
  await currencyTab.click();
  const currencyArea = shop.locator('.native-shop-scroll');
  await currencyArea.waitFor({ state: 'visible' });
  report.shopCurrenciesStyle = await scrollbarStyle(currencyArea, 'Shop Currencies');
  const currencyActions = await shop.locator('[data-native-path="button_navi_shop"][data-action^="shop-tab:"]').count();
  const currencyLabels = await shop.locator('[data-native-path^="shop_screen_header/"]').count();
  assert.ok(currencyActions >= 1, 'Shop navigation tab actions remain accessible');
  assert.ok(currencyLabels > 0, 'Shop currency header labels remain in the accessible scene');
  assert.ok(await shop.locator('.native-shop-scroll').count(), 'Currency panels remain rendered');
  await screenshot('shop-currencies');
  report.shopCurrencies = { tabAction: 'shop-tab:Currencies', tabActionCount: currencyActions, headerNodes: currencyLabels };
  report.checks.push('Shop Currencies opens through its tab action; currency header content remains rendered with hidden horizontal scrollbar chrome.');
  await page.keyboard.press('Escape');
  await page.locator('.native-home').waitFor({ state: 'visible' });

  await page.locator('.native-home [data-action="menu"]').click();
  const historyAction = page.locator('[data-action="history"]');
  await historyAction.waitFor({ state: 'visible' });
  await historyAction.click();
  const battlelog = page.locator('.native-battlelog-list');
  await battlelog.waitFor({ state: 'visible' });
  report.battlelogStyle = await scrollbarStyle(battlelog, 'Battlelog');
  const entries = await page.locator('.native-battlelog-entry').count();
  assert.equal(entries, seededHistory.length, 'Synthetic Battlelog has enough entries to exercise scrolling');
  const battlelogBefore = await battlelog.evaluate(list => list.scrollTop);
  const battlelogBox = await battlelog.boundingBox();
  assert.ok(battlelogBox);
  await page.mouse.move(battlelogBox.x + battlelogBox.width / 2, battlelogBox.y + battlelogBox.height * 0.55);
  await page.mouse.wheel(0, 320);
  const battlelogAfter = await waitForScroll(battlelog, 'scrollTop', battlelogBefore, 'Battlelog vertical wheel');
  await screenshot('battlelog-scrolled');
  report.battlelogWheel = { entries, before: battlelogBefore, after: battlelogAfter };
  report.checks.push('Battlelog responds to vertical wheel input with its browser scrollbar hidden.');
  await page.keyboard.press('Escape');
  await page.locator('.native-home').waitFor({ state: 'visible' });

  assert.deepEqual(report.diagnostics.pageErrors, [], 'No uncaught runtime errors');
  assert.deepEqual(report.diagnostics.consoleErrors, [], 'No unexpected console errors');
  assert.deepEqual(report.diagnostics.requestFailures, [], 'No unexpected failed requests');
  assert.deepEqual(report.diagnostics.httpErrors, [], 'No HTTP errors');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error?.stack ?? error);
  if (page && !page.isClosed()) {
    report.screenshots.failure = 'failure.png';
    await page.screenshot({ path: path.join(OUTPUT, 'failure.png'), fullPage: true }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  report.completedAt = new Date().toISOString();
  await writeFile(path.join(OUTPUT, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close();
  console.log(JSON.stringify(report, null, 2));
}
