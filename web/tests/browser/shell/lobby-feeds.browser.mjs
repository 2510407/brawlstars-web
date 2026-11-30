import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/lobby-feeds', timeout: 60000 };
const GRAPH_URL = '**/assets/native/lobby_routes/ui.json';
const report = { status: 'running', url: CONFIG.url, checks: [], devices: [], errors: [], failedRequests: [], expectedHttpFailures: [], expectedAudioAborts: [], nativeAndroidComparison: 'unrun', execution: 'not-run-by-authoring-agent' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });

function watchPage(page) {
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => {
    const failure = { url: request.url(), error: request.failure()?.errorText };
    (failure.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle)\.ogg(?:[?#]|$)/.test(failure.url) ? report.expectedAudioAborts : report.failedRequests).push(failure);
  });
  page.on('response', response => {
    if (response.status() >= 400) {
      const record = { status: response.status(), url: response.url() };
      if (response.status() === 503 && response.url().endsWith('/assets/native/lobby_routes/ui.json')) report.expectedHttpFailures.push(record);
      else report.failedRequests.push(record);
    }
  });
}

async function home(page) {
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  await page.waitForLoadState('networkidle');
}
async function clickHome(page, action) {
  const button = page.locator(`.native-home [data-action="${action}"]`).first();
  await button.scrollIntoViewIfNeeded();
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await button.tap(); else await button.click();
}
async function captureRoute(page, output, viewport, name) {
  await page.screenshot({ path: `${output}/${viewport}-${name}.png` });
}
async function checkNews(page, output, viewport) {
  const homeButton = page.locator('.native-home [data-action="news"]').first();
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await homeButton.tap(); else await homeButton.click();
  await page.waitForSelector('.native-lobby-feed [data-feed-route="news"]');
  const dialog = page.locator('.native-lobby-feed');
  const route = dialog.locator('[data-feed-route="news"]');
  assert.equal(await route.getAttribute('data-feed-state'), 'absent');
  assert.equal(await dialog.locator('[data-native-path="popup_news"]').count(), 1, 'NEWS must use the original single popup_news root');
  assert.equal(await dialog.locator('[data-native-path="popup_news_tabs"]').count(), 0, 'Do not stack the alternate NEWS tabs root');
  assert.equal(await dialog.locator('.native-history').count(), 0, 'NEWS must not route to battle log');
  const title = (await dialog.locator('[data-native-path="popup_news/title_txt"]').textContent())?.trim();
  assert.ok(title, 'The native popup_news title field must have its real localized title');
  assert.equal(title, (await dialog.getAttribute('aria-label'))?.trim());
  assert.equal(await route.locator('[role="alert"]').count(), 0, 'Absent feed data is not a WebView error');
  assert.doesNotMatch(await route.textContent() ?? '', /WEBVIEW.*LOAD.*ERROR/i);
  const close = dialog.locator('[data-native-path="popup_news/button_close"][data-action="feed:close"]');
  const back = dialog.locator('[data-native-path="popup_news/back_button"][data-action="feed:close"]');
  assert.equal(await close.count(), 1); assert.equal(await back.count(), 1);
  for (const [label, control] of [['close', close], ['back', back]]) {
    const box = await control.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, `NEWS ${label} control is visible`);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= page.viewportSize().width && box.y + box.height <= page.viewportSize().height, `NEWS ${label} control stays inside the viewport`);
  }
  await captureRoute(page, output, viewport, 'news');
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await close.tap(); else await close.click();
  await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.closest('.native-home [data-action="news"]') !== null), true, 'Closing NEWS returns focus to its home button');
  return { title, close, back };
}
async function checkEsports(page, output, viewport) {
  await clickHome(page, 'esports');
  await page.waitForSelector('.native-lobby-feed [data-feed-route="esports"]');
  const dialog = page.locator('.native-lobby-feed');
  const route = dialog.locator('[data-feed-route="esports"]');
  assert.equal(await route.getAttribute('data-feed-state'), 'absent');
  assert.equal(await dialog.locator('[data-native-path="esports_screen_area"]').count(), 1, 'ESPORTS uses the real esports_screen_area root');
  assert.equal(await dialog.locator('[data-native-path="popup_news"]').count(), 0);
  assert.equal(await dialog.locator('[data-native-path="popup_news_tabs"]').count(), 0);
  assert.equal(await dialog.locator('[data-native-path="esports_screen_area/title_txt"]').count(), 0, 'Do not fabricate a title inside the source esports root');
  const header = dialog.locator('.native-header');
  const headerTitle = (await header.locator('[data-native-path="screen_header/title_txt"]').textContent())?.trim();
  assert.ok(headerTitle, 'ESPORTS title is supplied by the native header adapter');
  assert.equal(headerTitle, (await dialog.getAttribute('aria-label'))?.trim());
  const back = header.locator('[data-native-path="screen_header/button_back"][data-action="close"]');
  assert.equal(await back.count(), 1);
  const box = await back.locator('[data-native-path="screen_header/button_back/@1"]').boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0);
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= page.viewportSize().width && box.y + box.height <= page.viewportSize().height, 'ESPORTS back control stays inside the viewport');
  await captureRoute(page, output, viewport, 'esports');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
  assert.equal(await page.locator('.native-home').count(), 1);
  return { headerTitle };
}

try {
  for (const device of [
    { name: 'desktop1280x720', width: 1280, height: 720 },
    { name: 'touch844x390', width: 844, height: 390, hasTouch: true, isMobile: true },
  ]) {
    const page = await browser.newPage({ viewport: { width: device.width, height: device.height }, hasTouch: device.hasTouch, isMobile: device.isMobile });
    watchPage(page);
    await home(page);
    const profileBefore = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])));
    const news = await checkNews(page, CONFIG.output, device.name);

    await clickHome(page, 'news');
    await page.waitForSelector('.native-lobby-feed [data-feed-route="news"]');
    const feedRoute = page.locator('.native-lobby-feed [data-feed-route="news"]');
    await page.setViewportSize({ width: device.width === 1280 ? 1024 : 800, height: device.height === 720 ? 640 : 360 });
    await page.waitForFunction(() => document.querySelector('.native-lobby-feed [data-feed-route="news"]')?.isConnected);
    assert.equal(await feedRoute.count(), 1);
    for (const selector of ['[data-native-path="popup_news/button_close"]', '[data-native-path="popup_news/back_button"]']) {
      const control = page.locator(`.native-lobby-feed ${selector}`);
      assert.equal(await control.count(), 1); assert.ok(await control.isVisible());
    }
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
    await page.setViewportSize({ width: device.width, height: device.height });
    const esports = await checkEsports(page, CONFIG.output, device.name);
    const afterRoutes = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])));
    assert.deepEqual(afterRoutes, profileBefore, 'Opening and closing feeds must not mutate local profile storage');

    await page.reload(); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
    await clickHome(page, 'news'); await page.waitForSelector('.native-lobby-feed [data-feed-route="news"]');
    assert.equal(await page.locator('.native-lobby-feed [data-native-path="popup_news"]').count(), 1);
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
    await clickHome(page, 'esports'); await page.waitForSelector('.native-lobby-feed [data-feed-route="esports"]');
    assert.equal(await page.locator('.native-lobby-feed [data-native-path="esports_screen_area"]').count(), 1);
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
    assert.deepEqual(await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)]))), profileBefore);
    report.devices.push({ ...device, newsTitle: news.title, esportsHeaderTitle: esports.headerTitle, routes: 'passed', resize: 'passed', reload: 'passed', localStorageUnchanged: true });
    await page.waitForLoadState('networkidle'); await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); watchPage(page); await home(page);
  const failProfile = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])));
  await page.route(GRAPH_URL, route => route.fulfill({ status: 503, contentType: 'text/plain', body: 'Induced lobby graph outage' }), { times: 1 });
  await clickHome(page, 'news'); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent() ?? '', /COULD NOT LOAD/i);
  await page.locator('.native-notice [data-action="close"]').first().click(); await page.waitForSelector('.native-notice', { state: 'detached' });
  await clickHome(page, 'news'); await page.waitForSelector('.native-lobby-feed [data-feed-route="news"]');
  assert.equal(await page.locator('.native-lobby-feed [data-native-path="popup_news"]').count(), 1, 'A fresh NEWS invocation retries successfully after HTTP 503');
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
  await page.reload(); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
  await page.route(GRAPH_URL, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: { sourceSha256: '0'.repeat(64), unresolved: [] } }) }), { times: 1 });
  await clickHome(page, 'news'); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent() ?? '', /COULD NOT LOAD/i);
  await page.locator('.native-notice [data-action="close"]').first().click(); await page.waitForSelector('.native-notice', { state: 'detached' });
  await clickHome(page, 'esports'); await page.waitForSelector('.native-lobby-feed [data-feed-route="esports"]');
  assert.equal(await page.locator('.native-lobby-feed [data-native-path="esports_screen_area"]').count(), 1);
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-lobby-feed', { state: 'detached' });

  await page.reload(); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/assets/native/lobby_routes/ui.json') && response.status() === 200);
  await page.route(GRAPH_URL, async route => { await gate; await route.continue(); }, { times: 1 });
  await clickHome(page, 'news'); await page.waitForSelector('.asset-loading');
  await page.locator('[data-action="cancel-load"]').click();
  release(); await (await responsePromise).finished();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.locator('.native-lobby-feed').count(), 0, 'A cancelled acquisition must not reopen NEWS after its delayed response resolves');
  assert.equal(await page.locator('.native-home').count(), 1);
  await clickHome(page, 'news'); await page.waitForSelector('.native-lobby-feed [data-feed-route="news"]');
  await captureRoute(page, CONFIG.output, 'desktop1280x720', 'news-retried-after-errors');
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-lobby-feed', { state: 'detached' });
  assert.deepEqual(await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)]))), failProfile);
  report.checks.push('NEWS uses one original popup_news root, shows its source title, and returns focus through the authored close control');
  report.checks.push('ESPORTS uses esports_screen_area with the native header adapter and closes with Escape');
  report.checks.push('Both feed routes survive resize and reload; absent data does not display a WebView error');
  report.checks.push('503 and graph-hash failures close cleanly and a later UI invocation retries successfully');
  report.checks.push('Delayed lobby-feed acquisition cancelled through cancel-load cannot reopen a stale route');
  report.checks.push('Feed navigation leaves localStorage profile data unchanged');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  assert.equal(report.expectedHttpFailures.length, 1);
  report.status = 'passed'; report.execution = 'executed-by-parent';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); report.execution = 'executed-by-parent'; process.exitCode = 1;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report, null, 2));
}
