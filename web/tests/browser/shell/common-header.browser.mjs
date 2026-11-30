import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/common-header';
const report = {
  status: 'authored-not-run', execution: 'parent-run-required', url, cases: [], errors: [],
  httpErrors: [], failedRequests: [], expectedMediaAborts: [], bundle: null,
  nativeAndroidComparison: 'unrun', limits: [
    'Browser checks use zero insets and browser nativeViewport projection; Android rendering is not exercised.',
    'The synthetic ARM64 oracle validates edge placement and flooring, not SVG/Android rendering parity.',
    'Home navigation is checked for returning to the lobby; profile persistence is asserted for Back only.'
  ]
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });

function watch(page) {
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() });
  });
  page.on('requestfailed', request => {
    const failure = { url: request.url(), error: request.failure()?.errorText };
    const pathname = new URL(failure.url).pathname;
    (failure.error === 'net::ERR_ABORTED' && request.resourceType() === 'media'
      && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(pathname)
      ? report.expectedMediaAborts : report.failedRequests).push(failure);
  });
}

function f(value) { return Math.fround(value); }

async function checkHeader(page, graph, width, title, route, rootName = 'screen_header') {
  const header = page.locator('.native-header:visible').first();
  await header.waitFor();
  if (title !== null) assert.equal((await header.locator('[data-native-path="screen_header/title_txt"]').textContent())?.trim(), title);
  const viewWidth = await header.locator('svg.native-scene').first().evaluate(svg => Math.ceil(svg.viewBox.baseVal.width));
  assert.ok(Number.isInteger(viewWidth) && viewWidth > 0, `${route}: native logical viewport width from SVG viewBox`);
  const root = graph.clips[graph.exports[rootName]];
  for (const [name, offset, edge] of [
    ['button_back', 512, -viewWidth / 2], ['button_home', -512, viewWidth / 2]
  ]) {
    const slot = root.names.indexOf(name);
    const frame = root.frames[0].find(entry => entry[0] === slot);
    assert.ok(frame, `${route}: authored ${name} placement exists`);
    const authored = graph.matrices[frame[1]];
    const expected = [...authored];
    expected[4] = Math.floor(f(f(f(authored[4]) + offset) + edge));
    expected[5] = Math.floor(f(authored[5]));
    const action = name === 'button_back' ? 'close' : 'lobby';
    const button = header.locator(`[data-native-path="${rootName}/${name}"][data-action="${action}"]`);
    assert.equal(await button.count(), 1, `${route}: ${name} is wired to ${action}`);
    const glyph = button.locator(`[data-native-path="${rootName}/${name}/@1"]`);
    assert.equal(await glyph.count(), 1, `${route}: ${name} visible glyph exists`);
    const box = await glyph.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, `${route}: ${name} glyph is visible`);
    assert.ok(box.x < width && box.x + box.width > 0 && box.y < page.viewportSize().height && box.y + box.height > 0,
      `${route}: ${name} glyph intersects the viewport`);
    const actual = await button.evaluate(element => {
      const matrix = element.parentElement?.transform.baseVal.consolidate()?.matrix;
      return matrix ? [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f] : null;
    });
    if (actual) actual.forEach((value, index) => { if (Object.is(value, -0)) actual[index] = 0; });
    if (Object.is(expected[4], -0)) expected[4] = 0;
    if (Object.is(expected[5], -0)) expected[5] = 0;
    assert.ok(actual && actual.length === 6, `${route}: rendered ${name} SVG matrix is parseable`);
    assert.deepEqual(actual, expected, `${route}: rendered ${name} matrix follows authored edge/floor placement`);
  }
  return { route, title, logicalWidth: viewWidth, authoredSource: rootName === 'screen_header' ? 'public/assets/native/ui.json: screen_header' : 'public/assets/native/mode_selector/ui.json: event_list_screen_header', edgeRule: 'Math.fround additions; floor x/y' };
}

async function click(page, selector, touch) {
  const target = page.locator(selector).first();
  if (touch) await target.tap(); else await target.click();
}

try {
  for (const viewport of [
    { name: 'desktop1280x720', width: 1280, height: 720, touch: false },
    { name: 'touch844x390', width: 844, height: 390, touch: true }
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      hasTouch: viewport.touch, isMobile: viewport.touch
    });
    const page = await context.newPage(); watch(page);
    await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
      version: 1, name: 'Header Audit Player', selected: 'shelly', favorite: 'shelly', mode: 'GemGrab', arena: '',
      difficulty: 'Normal', trophies: { shelly: 23 }, wins: 4, played: 6, sound: false, music: false,
      volume: 0.35, history: []
    })));
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.native-home');
      const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
      assert.ok(entry, 'compiled app entry exists');
      const bytes = await (await page.request.get(new URL(entry, url).href)).body();
      const bundle = { path: entry, sha256: createHash('sha256').update(bytes).digest('hex') };
      if (report.bundle) assert.deepEqual(bundle, report.bundle); else report.bundle = bundle;
      const nativeResponse = await page.request.get(new URL('/assets/native/ui.json', url).href);
      assert.equal(nativeResponse.status(), 200, 'public native UI graph is available');
      const graph = await nativeResponse.json();
      const originalProfile = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
      const viewportCases = [];
      const screenshots = [];
      const capture = async name => {
        const filename = `${viewport.name}-${name}.png`;
        await page.screenshot({ path: `${output}/${filename}` });
        screenshots.push(filename);
      };

      await click(page, '.native-home [data-action="modes"]', viewport.touch);
      await page.waitForSelector('.native-events');
      const modeGraph = await (await page.request.get(new URL('/assets/native/mode_selector/ui.json', url).href)).json();
      const eventsInitial = await checkHeader(page, modeGraph, viewport.width, 'CHOOSE EVENT', 'Events', 'event_list_screen_header');
      viewportCases.push(eventsInitial);
      await capture('events');
      await page.setViewportSize({ width: viewport.width + 37, height: viewport.height });
      await page.waitForFunction(previous => {
        const svg = document.querySelector('.native-events .native-header svg.native-scene');
        return svg && Math.ceil(svg.viewBox.baseVal.width) !== previous;
      }, eventsInitial.logicalWidth);
      const eventsResized = await checkHeader(page, modeGraph, viewport.width + 37, 'CHOOSE EVENT', 'Events resized', 'event_list_screen_header');
      assert.notEqual(eventsResized.logicalWidth, eventsInitial.logicalWidth, 'Resize updates logical SVG width');
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForFunction(expected => {
        const svg = document.querySelector('.native-events .native-header svg.native-scene');
        return svg && Math.ceil(svg.viewBox.baseVal.width) === expected;
      }, eventsInitial.logicalWidth);
      await checkHeader(page, modeGraph, viewport.width, 'CHOOSE EVENT', 'Events restored', 'event_list_screen_header');
      const eventsBack = page.locator('.native-events .native-header [data-native-path="event_list_screen_header/button_back/@1"]');
      if (viewport.touch) await eventsBack.tap(); else await eventsBack.click();
      await page.waitForSelector('.native-events', { state: 'detached' });
      assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), originalProfile, 'Back preserves the profile');

      await click(page, '.native-home [data-action="menu"]', viewport.touch);
      await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
      await click(page, '.native-nav-menu [data-action="settings"]', viewport.touch);
      await page.waitForSelector('.native-settings');
      viewportCases.push(await checkHeader(page, graph, viewport.width, 'SETTINGS', 'Settings'));
      await capture('settings');
      const settingsBack = page.locator('.native-settings .native-header [data-native-path="screen_header/button_back"]');
      await settingsBack.focus(); await page.keyboard.press('Enter');
      await page.waitForSelector('.native-settings', { state: 'detached' });
      assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), originalProfile, 'Keyboard Back preserves the profile');

      await click(page, '.native-home [data-action="brawlers"]', viewport.touch);
      await page.waitForSelector('.native-collection');
      viewportCases.push(await checkHeader(page, graph, viewport.width, null, 'Brawlers collection'));
      await capture('collection');
      await click(page, '.native-collection .native-brawler-card', viewport.touch);
      await page.waitForSelector('.native-brawler-detail');
      viewportCases.push(await checkHeader(page, graph, viewport.width, '', 'Brawler detail'));
      await capture('brawler');
      const detailHome = page.locator('.native-brawler-detail .native-header [data-native-path="screen_header/button_home"]');
      await detailHome.focus(); await page.keyboard.press('Space');
      await page.waitForSelector('.native-brawler-detail', { state: 'detached' });
      await page.waitForSelector('.native-home');
      await page.waitForLoadState('networkidle');
      assert.deepEqual(report.errors, [], 'No uncaught page errors');
      assert.deepEqual(report.httpErrors, [], 'No HTTP errors');
      assert.deepEqual(report.failedRequests, [], 'No unexpected failed requests');
      await page.screenshot({ path: `${output}/${viewport.name}.png` });
      report.cases.push({ ...viewport, headers: viewportCases, screenshots, backPointer: true, backEnter: true, homeSpace: true, resize: true, profilePreservedOnBack: true, status: 'passed' });
    } catch (error) {
      await page.screenshot({ path: `${output}/failure-${viewport.name}.png` }).catch(() => {});
      throw error;
    } finally { await context.close(); }
  }
  assert.deepEqual(report.errors, [], 'No uncaught page errors');
  assert.deepEqual(report.httpErrors, [], 'No HTTP errors');
  assert.deepEqual(report.failedRequests, [], 'No unexpected failed requests');
  report.status = 'passed'; report.execution = 'parent-run';
} catch (error) {
  report.status = 'failed'; report.execution = 'parent-run'; report.failure = String(error.stack ?? error); process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report, null, 2));
