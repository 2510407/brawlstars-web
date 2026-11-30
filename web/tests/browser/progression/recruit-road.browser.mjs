import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/recruit-road', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
const source = JSON.parse(await readFile(new URL('../../../public/assets/native/recruit_road/ui.json', import.meta.url), 'utf8'));
const texts = JSON.parse(await readFile(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const report = { status: 'running', checks: [], devices: [], errors: [], consoleErrors: [], expectedHttpErrors: [], nativeAndroidComparison: 'unrun', account: 'explicit all-playable local policy;no native account ingestion' };
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch(); let page, expectingHTTP = false;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') (expectingHTTP && /503/.test(m.text()) ? report.expectedHttpErrors : report.consoleErrors).push(m.text()); });
  const profile = () => page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  const home = async () => { await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); };
  const enter = () => page.locator('.native-home [data-action=collection]').click();
  await home(); const initial = await profile();
  expectingHTTP = true; await page.route('**/assets/native/recruit_road/data.json', route => route.fulfill({ status: 503, body: 'injected' }));
  await enter(); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /HTTP 503/); assert.equal(await profile(), initial);
  await page.unroute('**/assets/native/recruit_road/data.json'); expectingHTTP = false; await page.keyboard.press('Escape');
  await page.route('**/assets/native/recruit_road/ui.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await enter(); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /source identity changed/); assert.equal(await profile(), initial);
  await page.unroute('**/assets/native/recruit_road/ui.json'); await page.keyboard.press('Escape');
  const shape = Object.values(source.sprites)[0].path ?? Object.values(source.sprites)[0].tiles[0].path;
  expectingHTTP = true; await page.route('**' + shape, route => route.fulfill({ status: 503, body: 'injected raster failure' }));
  await enter(); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /artwork failed to load/); assert.equal(await profile(), initial);
  await page.unroute('**' + shape); expectingHTTP = false; await page.keyboard.press('Escape');
  report.checks.push('JSON HTTP/hash and raster acquisition failures leave the complete saved profile unchanged and expose a retryable failure');
  let release, reached, handled;
  const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { reached = resolve; }), continued = new Promise(resolve => { handled = resolve; });
  await page.route('**/assets/native/recruit_road/data.json', async route => { reached(); await gate; try { await route.continue(); } finally { handled(); } });
  await enter(); await waiting; await page.keyboard.press('Escape'); release(); await continued; await page.unroute('**/assets/native/recruit_road/data.json'); await page.waitForTimeout(300);
  assert.equal(await page.locator('.native-recruit-road').count(), 0); assert.equal(await profile(), initial);
  report.checks.push('Back during delayed acquisition invalidates the request;the eventual result cannot publish a view');
  await enter(); await page.waitForSelector('.native-recruit-road [data-native-path=fame_panel]');
  assert.equal(await page.locator('.native-collection').count(), 0);
  const backArrow = await page.locator('[data-native-path="recruit_road_screen_header/button_back/@1"]').evaluate(e => {
    const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { box: [r.x, r.y, r.width, r.height], action: hit?.closest('[data-action]')?.getAttribute('data-action') };
  });
  assert.equal(backArrow.action, 'close', 'The source Back arrow is above the title plate and receives its own hit');
  assert.equal(await page.locator('[data-native-path="fame_panel/fame_tier_title"]').textContent(), texts.TID_FAME_LOCKED_TITLE);
  assert.equal(await page.locator('[data-native-path="fame_panel/progress_bar"]').count(), 0);
  assert.equal(await profile(), initial); await page.screenshot({ path: CONFIG.output + '/road.png', timeout: 15000 });
  await page.locator('[data-action=recruit-info]').click(); await page.waitForSelector('.native-recruit-info'); await page.waitForTimeout(1150);
  assert.ok((await page.locator('.native-recruit-info').textContent()).includes(texts.TID_RECRUIT_ROAD_INFO_TITLE));
  await page.screenshot({ path: CONFIG.output + '/road-info.png', timeout: 15000 }); await page.keyboard.press('Escape');
  assert.equal(await page.locator('.native-recruit-info').count(), 0); assert.equal(await page.locator('[data-action=recruit-info]').evaluate(e => document.activeElement === e), true);
  await page.locator('[data-action=recruit-fame-info]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1150);
  assert.ok((await page.locator('.native-recruit-info').textContent()).includes(texts.TID_FAME_INFO_TITLE));
  assert.equal(await page.locator('[data-native-path="fame_info_screen_center/ok_button/TID_INFO_BUTTON_GOTIT"]').textContent(), texts.TID_INFO_BUTTON_GOTIT);
  await page.screenshot({ path: CONFIG.output + '/fame-info.png', timeout: 15000 }); await page.locator('[data-action=recruit-info-close]').click();
  assert.equal(await page.locator('[data-action=recruit-fame-info]').evaluate(e => document.activeElement === e), true);
  report.checks.push('The actual lobby route shows the source Fame panel and both localized information scenes;Escape,Got It,keyboard activation and focus return work');
  for (const [width, height] of [[1440, 900], [1281, 720], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
    const controls = await page.locator('.native-recruit-road [data-action]').evaluateAll(nodes => nodes.map(e => ({ action: e.getAttribute('data-action'), box: (() => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })() })));
    for (const action of ['close', 'recruit-info', 'recruit-fame-info']) {
      const box = controls.find(e => e.action === action)?.box; assert.ok(box && box[2] > 0 && box[3] > 0 && box[0] < width && box[0] + box[2] > 0 && box[1] < height && box[1] + box[3] > 0, JSON.stringify({ width, height, action, box }));
    }
    report.devices.push({ width, height, controls }); await page.screenshot({ path: `${CONFIG.output}/road-${width}x${height}.png`, timeout: 15000 });
  }
  await page.locator('.native-recruit-road [data-action=close]').click(); await page.waitForSelector('.native-home'); assert.equal(await page.locator('.native-recruit-road').count(), 0); assert.equal(await profile(), initial);
  report.checks.push('Four additional viewport geometries retain all controls and Back returns to the lobby without changing the profile');
  const touch = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }); touch.setDefaultTimeout(CONFIG.timeout); touch.on('pageerror', e => report.errors.push(e.message));
  await touch.goto(CONFIG.url); await touch.waitForSelector('.native-home'); const touchProfile = await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  await touch.locator('[data-action=collection]').tap(); await touch.waitForSelector('.native-recruit-road'); await touch.locator('[data-action=recruit-fame-info]').tap(); await touch.waitForTimeout(1150);
  await touch.screenshot({ path: CONFIG.output + '/touch-fame-info.png', timeout: 15000 }); await touch.locator('[data-action=recruit-info-close]').tap(); await touch.locator('.native-recruit-road [data-action=close]').tap(); await touch.waitForSelector('.native-home');
  assert.equal(await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile), touchProfile); report.checks.push('The ordinary touch route opens,shows source Fame information and returns without any profile write');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; if (page) await page.screenshot({ path: CONFIG.output + '/failure.png', timeout: 15000 }).catch(() => {}); }
finally { await writeFile(CONFIG.output + '/verification.json', JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
