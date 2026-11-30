import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/shop-async-controls';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const report = { status: 'running', base, runnerSha256: sha(await readFile(new URL(import.meta.url))),
  errors: [], failedResponses: [], scenarios: [], limits: ['Compiled browser lifecycle checks; no native pixel-parity or performance claim.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
try {
  for (const scenario of ['focus', 'tab-change', 'close']) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(response.url()); });
    await page.addInitScript(() => {
      localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'colt', sound: false, music: false }));
      const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
      window.__shopBlobs = new Set();
      window.__shopPortraitsCreated = 0;
      URL.createObjectURL = value => {
        const url = create(value); window.__shopBlobs.add(url);
        if (new Error().stack?.includes('/shop-pass-portraits-')) window.__shopPortraitsCreated++;
        return url;
      };
      URL.revokeObjectURL = url => { window.__shopBlobs.delete(url); revoke(url); };
    });
    let release, started;
    const waiting = new Promise(resolve => { started = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(/\/shop-pass-portraits-[^/]+\.js(?:\?.*)?$/, async route => {
      started(); await gate; await route.continue();
    });
    await page.goto(base); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type=module][src]').first().getAttribute('src');
    assert.match(entry, /^\/assets\/index-/);
    const bundle = { path: entry, sha256: sha(await (await page.request.get(new URL(entry, base).href)).body()) };
    if (process.env.BRAWL_EXPECTED_SHA) assert.equal(bundle.sha256, process.env.BRAWL_EXPECTED_SHA);
    if (report.bundle) assert.deepEqual(bundle, report.bundle); else report.bundle = bundle;
    await page.locator('[data-action=shop]').click(); await page.waitForSelector('.native-shop');
    await waiting;
    await page.evaluate(() => {
      window.__shopRefs = { dialog: document.querySelector('.native-shop'),
        values: document.querySelector('[data-action="shop-info:values"]'),
        tab: document.querySelector('[data-action="shop-tab:Currencies"]') };
    });
    if (scenario === 'focus') {
      await page.locator('[data-action="shop-info:values"]').focus(); release();
      await page.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 6);
      const retained = await page.evaluate(() => ({ dialog: window.__shopRefs.dialog === document.querySelector('.native-shop'),
        values: window.__shopRefs.values === document.querySelector('[data-action="shop-info:values"]'),
        tab: window.__shopRefs.tab === document.querySelector('[data-action="shop-tab:Currencies"]'),
        focused: document.activeElement === window.__shopRefs.values }));
      assert.deepEqual(retained, { dialog: true, values: true, tab: true, focused: true });
      report.scenarios.push({ scenario, retained });
      await page.screenshot({ path: output + '/focus-retained.png' });
    } else if (scenario === 'tab-change') {
      await page.locator('[data-action="shop-tab:Currencies"][data-native-path="button_navi_shop"]').click();
      await page.waitForSelector('.native-shop-currencies, .native-shop-gems');
      await page.evaluate(() => { window.__currencyRef = document.querySelector('.native-shop-gems'); });
      release();
      await page.waitForFunction(() => window.__shopPortraitsCreated === 6);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(() => document.querySelector('.native-shop-gems') === window.__currencyRef), true);
      assert.equal(await page.locator('.native-shop-pass-banner').count(), 0);
      report.scenarios.push({ scenario, currencyNodeRetained: true, passAbsent: true });
    } else {
      await page.locator('.native-shop [data-action=close]').click(); release();
      await page.waitForResponse(response => /\/shop-pass-portraits-[^/]+\.js/.test(response.url()));
      await page.waitForFunction(() => window.__shopPortraitsCreated === 6 && !document.querySelector('.native-shop') && window.__shopBlobs.size === 0);
      report.scenarios.push({ scenario, shopAbsent: true, blobsReleased: true });
    }
    await context.close();
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error); throw error;
} finally {
  await browser.close();
  await writeFile(output + '/runner.mjs', await readFile(new URL(import.meta.url)));
  await writeFile(output + '/verification.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
