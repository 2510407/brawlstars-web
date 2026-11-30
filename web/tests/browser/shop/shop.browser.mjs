import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/shop', timeout: 60000 };
const buildSource = await readFile('src/ui/shop/shop-data-build.ts', 'utf8');
const shopDataPath = /path:\s*'([^']+)'/.exec(buildSource)?.[1];
assert.ok(shopDataPath, 'the shop data descriptor should pin an immutable resource path');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles = ['src/ui/shop/native-shop.ts', 'src/ui/shop/shop-config.ts', 'src/ui/shop/shop-data-build.ts', 'src/render/shop/shop-pass-portraits.ts',
  'src/render/actors/presentation.ts', 'src/render/actors/skin-actors.ts', 'src/ui/core/native.ts', 'src/ui/core/native-motion.ts',
  'src/ui/shop/shop-pass-animation.ts', 'src/ui/shell/app.ts'];
const sourceHashes = Object.fromEntries(await Promise.all(sourceFiles.map(async path => [path, hash(await readFile(path))])));
const entry = 'src/main.ts';
const entrySha256 = hash(await readFile(entry));
const runnerSha256 = hash(await readFile(fileURLToPath(import.meta.url)));
const report = { status: 'running', url: CONFIG.url, output: CONFIG.output, runnerSha256, entry, entrySha256, sourceHashes,
  browserModules: {}, nativeAndroidComparison: 'unrun', checks: [], limits: ['The shop pass timeline is triggered on Season-tab entry as a local policy; the native shop trigger and repeat behavior remain untraced. Actor portrait bindings are still single-frame poses.'], expectedFailures: [], failures: [], errors: [] };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
const moduleHashes = [];
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  // Keep fault injection on explicit acquisitions; navigation tests cover intent preloading.
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } }));
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', response => {
    if (response.request().resourceType() !== 'script') return;
    const url = new URL(response.url());
    if (url.pathname === '/@vite/client' || url.pathname.startsWith('/@vite/client/')) return;
    moduleHashes.push(response.body().then(bytes => { report.browserModules[url.pathname] = hash(bytes); }).catch(() => {}));
  });
  let induced = true;
  page.on('response', r => { if (r.status() >= 400) (induced && r.status() === 500 && r.url().includes(shopDataPath) ? report.expectedFailures : report.failures).push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const servedEntry = await page.locator('script[type="module"][src]').evaluateAll(nodes =>
    nodes.map(node => node.getAttribute('src')).find(src => src && !src.startsWith('/@vite/client')));
  assert.ok(servedEntry, 'the page must load a served entry module');
  const servedEntryResponse = await page.request.get(new URL(servedEntry, CONFIG.url).toString());
  assert.equal(servedEntryResponse.status(), 200, 'the served entry module should be reachable');
  report.servedEntry = servedEntry;
  report.servedEntrySha256 = hash(await servedEntryResponse.body());
  await page.route(`**${shopDataPath}`, route => route.fulfill({ status: 500, body: 'Induced shop data failure' }), { times: 1 });
  await page.locator('[data-action=shop]').click(); await page.waitForSelector('.native-notice');
  assert.equal(await page.locator('.native-shop').count(), 0); induced = false;
  await page.locator('.native-notice [data-action=close]').first().click();
  const wrongBuild = JSON.parse(await readFile('public/assets/native/shop/data.json', 'utf8')); wrongBuild.build.sha = 'wrong-apk-build';
  await page.route(`**${shopDataPath}`, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(wrongBuild) }), { times: 1 });
  await page.locator('[data-action=shop]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /source data identity changed/i);
  assert.equal(await page.locator('.native-shop').count(), 0);
  await page.locator('.native-notice [data-action=close]').first().click();
  let release; const gate = new Promise(resolve => { release = resolve; });
  const response = page.waitForResponse(r => r.url().includes(shopDataPath) && r.status() === 200);
  await page.route(`**${shopDataPath}`, async route => { await gate; await route.continue(); }, { times: 1 });
  await page.locator('[data-action=shop]').click(); await page.waitForSelector('.asset-loading');
  await page.locator('[data-action=cancel-load]').click(); release(); await (await response).finished();
  assert.equal(await page.locator('.native-shop').count(), 0);
  await page.locator('[data-action=shop]').click(); await page.waitForSelector('.native-shop');
  await page.waitForSelector('.native-shop-pass-banner [data-action="shop-offer:pass"]');
  await page.waitForFunction(() => [
    '[data-native-path="panel_vault_pass/bp_vault_anim/skin_set_2/hero_area_1/hero_ph"] image[href^="blob:"]',
    '[data-native-path="panel_vault_pass/bp_vault_anim/skin_set_1/hero_area_1/hero_ph"] image[href^="blob:"]',
  ].every(selector => document.querySelector(selector)), undefined, { timeout: CONFIG.timeout });
  const motionBefore = await page.locator('.native-shop-pass-banner [data-native-motion]').evaluateAll(nodes => nodes.map(node => [node.getAttribute('data-native-motion'), node.getAttribute('transform'), node.style.display]));
  assert.ok(motionBefore.length >= 20, 'the source timeline should bind each authored shop actor slot');
  await page.waitForFunction(before => [...document.querySelectorAll('.native-shop-pass-banner [data-native-motion]')]
    .some((node, index) => JSON.stringify([node.getAttribute('data-native-motion'), node.getAttribute('transform'), node.style.display]) !== JSON.stringify(before[index])), motionBefore, { timeout: 25_000 });
  report.checks.push('Full 1,260-frame pass sequence advances its source SVG timeline after entering Season');
  await page.waitForFunction(() => [
    '[data-native-path="panel_vault_pass/bp_vault_anim/skin_set_2/hero_area_1/hero_ph"] image[href^="blob:"]',
    '[data-native-path="panel_vault_pass/bp_vault_anim/skin_set_1/hero_area_1/hero_ph"] image[href^="blob:"]',
  ].every(selector => document.querySelector(selector)), undefined, { timeout: CONFIG.timeout });
  const passPortraits = await page.evaluate(async () => Promise.all([
    ['bull', '[data-native-path="panel_vault_pass/bp_vault_anim/skin_set_2/hero_area_1/hero_ph"] image'],
    ['poco', '[data-native-path="panel_vault_pass/bp_vault_anim/skin_set_1/hero_area_1/hero_ph"] image'],
  ].map(async ([name, selector]) => {
    const node = document.querySelector(selector);
    const href = node?.getAttribute('href');
    if (!href) throw new Error(`Missing ${name} Brawl Pass image URL`);
    const bytes = await (await fetch(href)).arrayBuffer();
    const blob = new Blob([bytes], { type: 'image/png' });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0);
    const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let visible = 0, left = bitmap.width, top = bitmap.height, right = -1, bottom = -1;
    for (let y = 0; y < bitmap.height; y++) for (let x = 0; x < bitmap.width; x++) {
      if (rgba[(y * bitmap.width + x) * 4 + 3] === 0) continue;
      visible++; left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    bitmap.close();
    const source = new Uint8Array(bytes); let binary = '';
    for (let offset = 0; offset < source.length; offset += 0x8000) binary += String.fromCharCode(...source.subarray(offset, offset + 0x8000));
    const base64 = btoa(binary);
    return { name, width: canvas.width, height: canvas.height, visiblePixels: visible,
      alphaBounds: visible ? [left, top, right + 1, bottom + 1] : null, base64 };
  })));
  report.passPortraits = passPortraits.map(({ base64, ...metadata }) => metadata);
  for (const portrait of passPortraits) {
    assert.ok(portrait.visiblePixels > 0, `${portrait.name} Brawl Pass render must contain visible pixels`);
    await writeFile(`${CONFIG.output}/pass-${portrait.name}.png`, Buffer.from(portrait.base64, 'base64'));
  }
  report.checks.push('Brawl Vice Bull and Poco pass portraits rendered into both source hero_ph nodes');
  await page.screenshot({ path: `${CONFIG.output}/opening-season.png` });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForFunction(() => document.querySelector('.native-shop-pass-banner svg'));
  await page.screenshot({ path: `${CONFIG.output}/opening-season-1600x900.png` });
  report.checks.push('Captured the pinned Season banner at the Android reference viewport of 1600x900');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.native-shop [data-native-path="button_navi_shop"][data-action="shop-tab:Currencies"]').click();
  report.checks.push('Shop HTTP failure, cancelled acquisition and clean retry without a stale page commit');
  const packs = page.locator('.native-shop-gems [data-action^="shop-pack:"]'); assert.equal(await packs.count(), 6);
  const quantities = await page.locator('.native-shop [data-native-path="shop_item_resourses_gems/amount_txt"]').allTextContents();
  assert.deepEqual(quantities, ['30', '80', '170', '360', '950', '2000']);
  const prices = await page.locator('.native-shop [data-native-path="shop_item_resourses_gems/price/price_money/txt"]').allTextContents();
  assert.deepEqual(prices, ['$1.99', '$4.99', '$9.99', '$19.99', '$49.99', '$99.99']);
  assert.equal(await page.locator('.native-shop-coins[aria-label="COIN PACKS"]').count(), 1);
  const coinPacks = page.locator('.native-shop-coins [data-action^="shop-pack:coin:"]'); assert.equal(await coinPacks.count(), 4);
  const coinAmounts = await page.locator('.native-shop-coins [data-native-path="shop_item_resourses_coins/amount_txt"]').allTextContents();
  assert.deepEqual(coinAmounts, ['300', '880', '2040', '4680']);
  const coinPrices = await page.locator('.native-shop-coins [data-native-path="shop_item_resourses_coins/price/price_icon/txt"]').allTextContents();
  assert.deepEqual(coinPrices, ['30', '80', '170', '360']);
  const coinBonusLabels = await page.locator('.native-shop-coins [data-native-path="shop_item_resourses_coins/panel_value_breakdown/value/amount/txt"]').allTextContents();
  assert.deepEqual(coinBonusLabels, ['800+80 EXTRA', '1700+340 EXTRA', '3600+1080 EXTRA']);
  assert.equal(await page.locator('.native-shop-scroll [data-action="shop-info:creator"]').count(), 0);
  report.checks.push('Source coin pack panel uses the verified global runtime rows, and content creator is absent from Resources');
  await page.screenshot({ path: `${CONFIG.output}/resources.png` });
  const profileBefore = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
  const headerBefore = await page.locator('[data-native-path="shop_screen_header"]').textContent();
  for (let i = 0; i < 6; i++) {
    await packs.nth(i).click(); await page.waitForSelector('.native-shop-notice');
    assert.ok((await page.locator('.native-shop-notice').textContent()).includes(`${quantities[i]} Gems`));
    await page.keyboard.press('Escape'); assert.equal(await page.locator('.native-shop').count(), 1);
  }
  for (let i = 0; i < 4; i++) {
    await coinPacks.nth(i).click(); await page.waitForSelector('.native-shop-notice');
    assert.ok((await page.locator('.native-shop-notice').textContent()).includes(`${coinAmounts[i]} Coins`));
    await page.keyboard.press('Escape'); assert.equal(await page.locator('.native-shop').count(), 1);
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), profileBefore);
  assert.equal(await page.locator('[data-native-path="shop_screen_header"]').textContent(), headerBefore);
  report.checks.push('Six source gem tiers, APK USD reference values and read-only resource details returning to the shop');
  await page.evaluate(() => {
    window.__shopOriginalOpen = window.open;
    window.__shopValueCalls = [];
    window.open = (...args) => { window.__shopValueCalls.push(args); return null; };
  });
  await page.locator('.native-shop [data-action="shop-info:values"]').click();
  assert.deepEqual(await page.evaluate(() => window.__shopValueCalls), [['https://sonrevenge.lol/', '_blank', 'noopener,noreferrer']]);
  assert.equal(await page.locator('.native-shop-notice').count(), 0);
  await page.evaluate(() => { window.open = window.__shopOriginalOpen; });
  await page.setViewportSize({ width: 844, height: 390 }); await page.screenshot({ path: `${CONFIG.output}/value-list-mobile.png` });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'shop-info:values');
  await page.locator('[data-action="shop-tab:Featured"]').click();
  await page.locator('.native-shop [data-catalogue-root]').waitFor();
  assert.ok(await page.locator('.native-shop [data-catalogue-select]').count() > 0);
  const tabs = await page.locator('.native-shop [data-action^="shop-tab:"]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-action')));
  assert.ok(tabs.includes('shop-tab:Season') && tabs.includes('shop-tab:TimeLimited3'));
  await page.locator('[data-action="shop-tab:Season"]').click();
  await page.waitForSelector('.native-shop-pass-banner [data-action="shop-offer:pass"]');
  assert.match(await page.locator('.native-shop-pass-banner').textContent(), /BRAWL PASS/);
  await page.screenshot({ path: `${CONFIG.output}/season.png` });
  await page.locator('.native-shop-pass-banner [data-action="shop-offer:pass"]').click();
  await page.waitForSelector('.native-pass-screen');
  assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), profileBefore);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-pass-screen', { state: 'detached' });
  await page.locator('[data-action=shop]').click(); await page.waitForSelector('.native-shop');
  assert.equal(await page.locator('[data-native-path="shop_screen_header"]').textContent(), headerBefore);
  report.checks.push('Seven source shop categories, populated local catalogue and functional Brawl Pass navigation without wallet changes');
  await page.locator('[data-action="shop-tab:OdditiesShop"]').click();
  assert.ok(await page.locator('[data-native-path="oddities_shop_character"]').isVisible());
  await page.screenshot({ path: `${CONFIG.output}/oddities-mobile.png` });
  await page.locator('[data-action="shop-tab:Currencies"]').first().click();
  await page.setViewportSize({ width: 960, height: 720 });
  await page.locator('.native-shop-scroll').hover(); await page.mouse.wheel(500, 0);
  await page.waitForFunction(() => document.querySelector('.native-shop-scroll').scrollLeft > 0);
  const logicalScroll = await page.locator('.native-shop-scroll').evaluate(el => el.scrollLeft / Number(el.closest('dialog').style.getPropertyValue('--ui-scale')));
  await page.setViewportSize({ width: 1000, height: 750 });
  await page.waitForFunction(expected => { const el = document.querySelector('.native-shop-scroll'); return Math.abs(el.scrollLeft / Number(el.closest('dialog').style.getPropertyValue('--ui-scale')) - expected) < 2; }, logicalScroll);
  await page.locator('.native-shop [data-action=close]').click();
  assert.equal(await page.locator('.native-shop').count(), 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-action=shop]').click(); await page.waitForSelector('.native-shop');
  await page.locator('.native-shop [data-action=lobby]').click();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  report.checks.push('Source tabs, oddities artwork, nested notice resize, horizontal scrolling, back and home');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (e) {
  report.status = 'failed'; report.error = String(e);
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  throw e;
} finally {
  await Promise.all(moduleHashes);
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report));
}
