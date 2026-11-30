import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5199';
const output = resolve(process.env.BRAWL_OUTPUT ?? 'test-results/random-skins-compiled');
await mkdir(output, { recursive: true });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const runner = await readFile(new URL(import.meta.url));
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const errors = [], failedResponses = [], checks = [];
let bundle;
try {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1024, height: 576 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', async r => {
      if (r.status() >= 400) failedResponses.push(r.url() + ': ' + r.status());
      if (r.status() === 200 && /^\/assets\/index-[^/]+\.js$/.test(new URL(r.url()).pathname)) bundle = { path: new URL(r.url()).pathname, sha256: sha(await r.body()) };
    });
    await page.addInitScript(() => { if (!localStorage.getItem('brawlstars.dev.profile.v1')) localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'bull', music: false, sound: false })); });
    const openHero = async () => {
      await page.waitForSelector('.native-home', { timeout: 60000 });
      await page.locator('[data-action=brawlers]').click();
      await page.locator('#brawler-search').fill('bull');
      await page.locator('.native-brawler-card[data-value=bull]').click();
      await page.waitForSelector('.native-brawler-detail [data-action=skin-selector]');
    };
    const badge = () => page.locator('.native-brawler-detail [data-native-path$="/random_active_indicator"]');
    const openSelector = async () => {
      await page.locator('.native-brawler-detail [data-action=skin-selector]').click();
      await page.waitForSelector('.native-skin-selector [role=switch]');
    };
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).skinPreferences);
    await page.goto(url); await openHero();
    assert.equal(await badge().count(), 0);
    await openSelector();
    const toggle = page.getByRole('switch', { name: 'Random Skin' });
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    assert.equal(await badge().count(), 1);
    const first = page.locator('[data-selector-skin]').first(), name = await first.getAttribute('data-selector-skin');
    await first.click();
    assert.ok((await saved()).randomSkinExcludedByBrawler.bull.includes(name));
    assert.equal(await page.locator('[data-selector-skin]').first().locator('[data-native-path$="/icon_ban"]').count(), 1);
    await page.screenshot({ path: resolve(output, `random-on-${viewport.width}.png`) });
    await page.reload(); await openHero();
    assert.equal(await badge().count(), 1);
    await openSelector();
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    assert.ok((await saved()).randomSkinExcludedByBrawler.bull.includes(name));
    await toggle.focus(); await page.keyboard.press('Space');
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    assert.equal(await badge().count(), 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-skin-selector', { state: 'detached' });
    await page.screenshot({ path: resolve(output, `random-off-${viewport.width}.png`) });
    checks.push({ viewport, enabledByClick: true, excludedSkin: name, persistedAfterReload: true, disabledByKeyboard: true, badgeConditional: true });
    await context.close();
  }
  assert.deepEqual(errors, []); assert.deepEqual(failedResponses, []);
  assert.ok(bundle);
  await writeFile(resolve(output, 'runner.mjs'), runner);
  await writeFile(resolve(output, 'verification.json'), JSON.stringify({ status: 'passed', url, bundle, runnerSha256: sha(runner), checks, errors, failedResponses,
    limits: ['UI and persistent random pool checked; local battle draw has focused unit coverage, no native RNG equivalence claimed.'] }, null, 2));
  console.log(JSON.stringify({ status: 'passed', bundle, checks: checks.length }));
} finally { await browser.close(); }
