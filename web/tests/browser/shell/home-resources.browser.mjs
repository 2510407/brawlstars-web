import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/home-resources', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
const KEYS = { Coins: 'TID_TOP_TOOL_TIP_COINS', Diamonds: 'TID_TOP_TOOL_TIP_GEMS', PowerPoints: 'TID_TOP_TOOL_TIP_POWER_POINTS' };
const texts = JSON.parse(await readFile('public/assets/native/texts.json', 'utf8')), graph = JSON.parse(await readFile('public/assets/native/buffies_common/ui.json', 'utf8'));
const report = { status: 'running', checks: [], errors: [], consoleErrors: [], expectedHttpErrors: [], nativeAndroidComparison: 'unrun' };
const plain = text => text.replace(/<\/?c[0-9a-f]*>/gi, '').replace(/\\+n/g, ' ').replace(/\s+/g, ' ').trim();
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch(); let page, expectedHTTP = false;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') (expectedHTTP && /503/.test(m.text()) ? report.expectedHttpErrors : report.consoleErrors).push(m.text()); });
  const saved = () => page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  const button = currency => page.locator(`.native-home [data-action="home-resource:${currency}"]`);
  const popup = () => page.locator('.native-home-resource-popover');
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({version:1, selected:'shelly', arena:'Gemgrab1', sound:false, music:false})));
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); await page.waitForTimeout(100); const initial = await saved();
  expectedHTTP = true; await page.route('**/assets/native/buffies_common/ui.json', r => r.fulfill({ status: 503, body: 'injected resource source failure' }));
  await button('PowerPoints').click(); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /503/); assert.equal(await saved(), initial);
  await page.unroute('**/assets/native/buffies_common/ui.json'); expectedHTTP = false; await page.keyboard.press('Escape');
  await page.route('**/assets/native/buffies_common/ui.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await button('PowerPoints').click(); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /identity changed/); assert.equal(await saved(), initial);
  await page.unroute('**/assets/native/buffies_common/ui.json'); await page.keyboard.press('Escape');
  const raster = Object.values(graph.sprites)[0].path; expectedHTTP = true; await page.route('**' + raster, r => r.fulfill({ status: 503, body: 'injected resource raster failure' }));
  await button('PowerPoints').click(); await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /artwork failed/); assert.equal(await saved(), initial);
  await page.unroute('**' + raster); expectedHTTP = false; await page.keyboard.press('Escape');
  report.checks.push('HTTP,source hash and raster failures show a retryable error and preserve the complete profile');
  let release, reached; const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { reached = resolve; });
  await page.route('**/assets/native/buffies_common/ui.json', async r => { reached(); await gate; await r.continue(); });
  await button('PowerPoints').click(); await waiting; await page.keyboard.press('Escape'); release(); await page.unroute('**/assets/native/buffies_common/ui.json', { behavior: 'wait' }); await page.waitForTimeout(200);
  assert.equal(await popup().count(), 0); assert.equal(await saved(), initial);
  report.checks.push('Escape cancels delayed acquisition;the completed request cannot resurrect a popover');
  await page.reload(); await page.waitForSelector('.native-home');
  assert.equal(await button('Bling').count(), 0, 'Bling is not part of the home resource bar');
  let resizedRelease, resizedReached; const resizedGate = new Promise(resolve => { resizedRelease = resolve; }), resizedWaiting = new Promise(resolve => { resizedReached = resolve; });
  await page.route('**/assets/native/buffies_common/ui.json', async r => { resizedReached(); await resizedGate; await r.continue(); });
  await button('PowerPoints').click(); await resizedWaiting; await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(150); resizedRelease();
  await page.waitForSelector('.native-home-resource-popover'); await page.unroute('**/assets/native/buffies_common/ui.json', { behavior: 'wait' });
  assert.equal(await button('PowerPoints').getAttribute('aria-busy'), null); assert.equal(await button('PowerPoints').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(150);
  report.checks.push('Resize during the first delayed acquisition retargets the rebuilt lobby button and completes without a stuck busy state');
  for (const currency of Object.keys(KEYS)) {
    await button(currency).focus(); await page.keyboard.press('Enter'); await page.waitForSelector(`.native-home-resource-popover[data-currency="${currency}"]`);
    const actual = await popup().locator('text > tspan').allTextContents(); assert.equal(plain(actual.join(' ')), plain(texts[KEYS[currency]])); assert.ok(!actual.join('').includes('\\'));
    const renderedSize = Number(await popup().locator('[data-native-path="popover_text_left/text"] > text').getAttribute('font-size'));
    assert(renderedSize >= 17, `Explanation must retain its readable source size, received ${renderedSize}`);
    assert.equal(await button(currency).getAttribute('aria-expanded'), 'true'); assert.equal(await saved(), initial);
    const geometry = await popup().locator('[data-native-path="popover_9slice"]').boundingBox(); assert.ok(geometry.x >= 0 && geometry.y >= 0 && geometry.x + geometry.width <= 1280.01 && geometry.y + geometry.height <= 720.01, JSON.stringify(geometry));
    const baselines = await popup().locator('text > tspan').evaluateAll(nodes => nodes.map(e => ({ text: e.textContent, y: Number(e.getAttribute('y')) })));
    const blank = baselines.findIndex(e => !e.text); assert.ok(blank > 0 && blank + 1 < baselines.length); assert.ok(baselines[blank + 1].y - baselines[blank - 1].y > 30);
    await page.screenshot({ path: `${CONFIG.output}/${currency}.png` }); await page.keyboard.press('Escape');
    assert.equal(await popup().count(), 0); assert.equal(await button(currency).evaluate(e => document.activeElement === e), true);
  }
  report.checks.push('All three home source explanations,paragraphs and colored resource names appear;keyboard activation,Escape and focus return work without a profile write');
  await button('PowerPoints').click(); await page.waitForSelector('.native-home-resource-popover'); await button('PowerPoints').click(); assert.equal(await popup().count(), 0);
  await button('PowerPoints').click(); await page.waitForSelector('.native-home-resource-popover'); await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(150); assert.equal(await popup().count(), 1);
  await page.screenshot({ path: `${CONFIG.output}/resized.png` }); await page.locator('.native-home [data-action=collection]').click(); await page.waitForSelector('.native-recruit-road'); assert.equal(await popup().count(), 0); await page.keyboard.press('Escape');
  assert.equal(await saved(), initial); report.checks.push('Repeated resource click toggles the bubble;resize reanchors it and navigation disposes it');
  const touch = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }); touch.setDefaultTimeout(CONFIG.timeout); touch.on('pageerror', e => report.errors.push(e.message));
  await touch.goto(CONFIG.url); await touch.waitForSelector('.native-home'); const before = await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  await touch.locator('[data-action="home-resource:PowerPoints"]').tap(); await touch.waitForSelector('.native-home-resource-popover'); await touch.screenshot({ path: `${CONFIG.output}/touch.png` });
  await touch.locator('[data-action="home-resource:Coins"]').tap(); await touch.waitForSelector('.native-home-resource-popover[data-currency=Coins]'); await touch.locator('.native-home [data-action=collection]').tap(); await touch.waitForSelector('.native-recruit-road'); assert.equal(await touch.locator('.native-home-resource-popover').count(), 0);
  assert.equal(await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile), before); report.checks.push('Touch opens,switches and dismisses resource explanations without writing balances or profile'); await touch.close();
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png`, timeout: 15000 }).catch(() => {}); }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
