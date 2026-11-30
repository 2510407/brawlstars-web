import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174', output: process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-gallery-flow', profile: 'brawlstars.dev.profile.v1', archive: 'brawlstars.dev.mapmaker.v1', count: 10 };
const data = JSON.parse(await readFile(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const catalogue = data.catalogue, environment = catalogue.environments[0];
const fixture = { version: 1, build: catalogue.source.build.sha, templates: catalogue.source.csvSha256['csv_logic/map_templates.csv'], records: Array.from({ length: CONFIG.count }, (_, index) => ({ id: `gallery-${index}`, name: `Gallery ${index}`, environment: environment.key, rows: catalogue.templates[environment.template].rows })) };
const report = { status: 'running', url: CONFIG.url, browserRun: true, nativeAndroidComparison: 'unrun', fixture: 'Ten synthetic local map records using unchanged APK template rows. No remote or account map data.', checks: [], cases: [], errors: [], failedRequests: [], expectedAudioAborts: [], unexpectedHttp: [], screenshots: [], bundle: null, lifecycle: [] };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let active;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(({ fixture, profileKey, archiveKey }) => {
      localStorage.setItem(archiveKey, JSON.stringify(fixture));
      localStorage.setItem(profileKey, JSON.stringify({ version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false }));
    }, { fixture, profileKey: CONFIG.profile, archiveKey: CONFIG.archive });
    const page = await context.newPage(); active = page; page.setDefaultTimeout(60000);
    let stage = 'boot';
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) report.lifecycle.push({ viewport: width, stage, event: 'navigation', url: frame.url(), time: Date.now() }); });
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => {
      const failure = { url: request.url(), error: request.failure()?.errorText, stage, time: Date.now() };
      (failure.error === 'net::ERR_ABORTED' && /\/assets\/audio\//.test(failure.url) ? report.expectedAudioAborts : report.failedRequests).push(failure);
    });
    page.on('response', response => { if (response.status() >= 400) report.unexpectedHttp.push({ url: response.url(), status: response.status() }); });
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
    const bundlePath = await page.locator('script[type="module"][src^="/assets/index-"],script[type="module"][src^="/src/main.ts"]').getAttribute('src');
    report.bundle = bundlePath.startsWith('/assets/index-')
      ? { path: bundlePath, sha256: createHash('sha256').update(await (await page.request.get(new URL(bundlePath, CONFIG.url).href)).body()).digest('hex') }
      : { path: bundlePath, sourceDigest: 'checked separately by the localhost source report' };
    const profileBefore = await page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
    const click = async action => { const element = page.locator(`[data-action="${action}"]`).last(); if (touch) await element.tap(); else await element.click(); };
    stage = 'open'; await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    const header = page.locator('.mapmaker-gallery-header');
    assert.equal(await header.locator('[data-native-path="event_list_screen_header"]').count(), 1);
    assert.equal(await header.locator('[data-native-path="screen_header"],[data-native-path$="/title_txt"]').count(), 0);
    const initialHeader = await header.locator('[data-native-path="event_list_screen_header/button_back"]').evaluate(node => ({
      matrix: node.parentElement.getAttribute('transform'),
      layer: node.ownerSVGElement.querySelector('[data-native-path="event_list_screen_header"]').parentElement.getAttribute('transform'),
    }));
    assert.ok(initialHeader.matrix && initialHeader.layer, 'source header and root transforms are present');
    assert.match(initialHeader.layer, /translate\([\d.]+ 0\)/, 'header root has no browser vertical offset');
    const cards = page.locator('.mapmaker-create-card,.mapmaker-card');
    assert.equal(await cards.count(), CONFIG.count + 1);
    assert.equal(await page.locator('[data-mapmaker-banner]').count(), CONFIG.count + 1, 'every card has a source banner');
    assert.equal(await page.locator('.mapmaker-create-card [data-mapmaker-banner]').getAttribute('data-mapmaker-banner'), 'event_canyon_banner');
    const geometry = await cards.evaluateAll(nodes => nodes.map(node => ({ x: parseFloat(node.style.left), y: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) })));
    const createHit = await page.locator('[data-action="mapmaker:new"]').boundingBox();
    assert.ok(createHit && createHit.width <= geometry[0].width + 1 && createHit.height <= geometry[0].height + 1, 'masked banner art does not enlarge the card action');
    for (let index = 0; index < geometry.length; index++) {
      const item = geometry[index];
      if (index % 2) {
        assert.equal(item.x, geometry[index - 1].x, 'second card remains in the same column');
        assert.ok(Math.abs(item.y - geometry[index - 1].y - item.height) <= 2, 'two rows use card height, including native floor');
      } else if (index > 0) {
        assert.ok(Math.abs(item.x - geometry[index - 2].x - item.width) <= 2, 'next pair advances horizontally');
        assert.equal(item.y, geometry[0].y, 'next column returns to first row');
      }
    }
    const scroll = page.locator('.mapmaker-scroll');
    assert.equal(await scroll.evaluate(node => node.scrollWidth > node.clientWidth), true, 'seeded gallery has horizontal overflow');
    stage = 'menus'; await click('mapmaker:record-menu:gallery-8');
    const scrolled = await scroll.evaluate(node => node.scrollLeft);
    assert.ok(scrolled > 0, 'later card is reachable through horizontal scroll');
    await page.locator('[data-action="mapmaker:rename:gallery-8"]').focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.mapmaker-card-menu').count(), 0, 'Escape closes only the card menu');
    assert.equal(await page.locator('dialog.native-mapmaker[data-phase="list"]').count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'mapmaker:record-menu:gallery-8', 'closing a menu returns keyboard focus to its source button');
    await click('mapmaker:record-menu:gallery-8');
    await click('mapmaker:record-menu:gallery-8');
    assert.equal(await scroll.evaluate(node => node.scrollLeft), scrolled, 'closing a menu preserves gallery scroll');
    await click('mapmaker:record-menu:gallery-8');
    await click('mapmaker:rename:gallery-8');
    await page.locator('#mapmaker-rename').fill('Renamed Gallery');
    await click('mapmaker:rename-confirm');
    await page.waitForSelector('#mapmaker-rename', { state: 'detached' });
    assert.equal(await scroll.evaluate(node => node.scrollLeft), scrolled, 'rename redraw preserves gallery scroll');
    const archive = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), CONFIG.archive);
    assert.equal(archive.records.find(row => row.id === 'gallery-8').name, 'Renamed Gallery');
    if (await page.locator('.mapmaker-card-menu').count()) await page.keyboard.press('Escape');
    stage = 'edit-return';
    if (touch) await click('mapmaker:open:gallery-8');
    else { await page.locator('[data-action="mapmaker:open:gallery-8"]').focus(); await page.keyboard.press('Enter'); }
    await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]');
    await click('mapmaker:quit');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    assert.equal(await scroll.evaluate(node => node.scrollLeft), scrolled, 'returning from the editor preserves the gallery region');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), profileBefore, 'gallery operations preserve profile');
    stage = 'resize'; await page.setViewportSize({ width: width - 40, height });
    await page.waitForTimeout(100);
    assert.ok(await scroll.evaluate(node => node.scrollLeft) > 0, 'resize keeps the active gallery region');
    const screenshot = `gallery-${width}x${height}.png`;
    await page.screenshot({ path: path.join(CONFIG.output, screenshot) }); report.screenshots.push(screenshot);
    stage = 'header-navigation';
    const scrollBeforeNotice = await scroll.evaluate(node => node.scrollLeft);
    await click('mapmaker:leaderboards');
    await page.waitForSelector('dialog.native-leaderboards[data-leaderboard-state="unavailable"]');
    assert.equal(await page.locator('dialog.native-leaderboards [data-native-path="leaderboards_screen_header"]').count(), 1);
    assert.equal(await page.locator('dialog.native-leaderboards .leaderboards-status').innerText(), 'Rankings are unavailable.');
    assert.equal(await page.locator('dialog.native-leaderboards .leaderboards-row').count(), 0);
    await click('leaderboards:group:legacy');
    assert.equal(await page.locator('dialog.native-leaderboards [data-action="leaderboards:tab:clubs"]').count(), 0);
    await click('leaderboards:tab:heroes');
    assert.equal(await page.locator('dialog.native-leaderboards').getAttribute('data-leaderboard-state'), 'unavailable');
    const leaderboardScreenshot = `leaderboards-${width}x${height}.png`;
    await page.screenshot({ path: path.join(CONFIG.output, leaderboardScreenshot) }); report.screenshots.push(leaderboardScreenshot);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('dialog.native-leaderboards').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'mapmaker:leaderboards');
    assert.equal(await scroll.evaluate(node => node.scrollLeft), scrollBeforeNotice, 'unavailable notice retains the gallery and its scroll');
    if (touch) await click('close');
    else { await header.locator('[data-action="close"]').focus(); await page.keyboard.press('Enter'); }
    await page.waitForSelector('dialog.native-mapmaker', { state: 'detached' });
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    if (touch) await click('lobby');
    else { await page.locator('.mapmaker-gallery-header [data-action="lobby"]').focus(); await page.keyboard.press('Space'); }
    await page.waitForSelector('dialog.native-mapmaker', { state: 'detached' });
    assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), profileBefore, 'header navigation preserves profile');
    report.checks.push(`${width}x${height}: two native rows, horizontal columns, reachable context menu, scroll retained over menu/rename/resize and profile unchanged.`);
    report.cases.push({ viewport: { width, height, touch }, result: 'passed', cards: CONFIG.count + 1, boundedActions: true, menuFocusRestored: true, scrollRoundTrip: true, profileUnchanged: true, nativeGalleryHeader: true, headerBackAndHome: true, leaderboardRouteRetainsGallery: true, headerKeyboardOrTouch: true });
    stage = 'close'; await page.waitForLoadState('networkidle');
    page.removeAllListeners('requestfailed');
    await context.close(); active = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.unexpectedHttp, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error);
  if (active && !active.isClosed()) await active.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, checks: report.checks, errors: report.errors, failedRequests: report.failedRequests, failure: report.failure, output: CONFIG.output }, null, 2));
}
