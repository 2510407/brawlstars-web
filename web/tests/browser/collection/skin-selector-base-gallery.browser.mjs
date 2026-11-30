import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/skin-selector-base-gallery';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.setDefaultTimeout(60000);
const report = { status: 'running', base, errors: [], galleries: [], runnerSha256: hash(await readFile(new URL(import.meta.url))) };
page.on('pageerror', error => report.errors.push(error.message));
try {
  await page.addInitScript(() => {
    if (!localStorage.getItem('brawlstars.dev.profile.v1')) localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'shelly', sound: false, music: false }));
  });
  await page.goto(base);
  await page.waitForSelector('.native-home');
  report.entry = await page.locator('script[type=module][src]:not([src="/@vite/client"])').first().getAttribute('src');
  report.entrySha256 = hash(await (await page.request.get(new URL(report.entry, base).href)).body());
  const catalogue = await (await page.request.get(new URL('/assets/native/skin_catalogue/d6d79d0fb92448f9157475876dcd1802dcb2b0423582f4c33a5b6a166bf6a885.json', base).href)).json();
  await page.locator('[data-action=brawlers]').click();
  for (const id of ['shelly', 'colt', 'nita', 'bull', 'brock', 'spike']) {
    const row = catalogue.roster.find(row => row.id === id);
    assert.ok(row, `Pinned roster includes ${id}`);
    await page.locator('#brawler-search').fill(id);
    await page.locator(`.native-brawler-card[data-value="${id}"]`).click();
    await page.waitForSelector('.native-brawler-detail');
    await page.locator('[data-action=skin-selector]').click();
    await page.waitForSelector('.native-skin-selector');
    const cards = page.locator('[data-selector-skin]');
    assert.equal(await cards.count(), row.skins.filter(skin => !skin.disabled).length);
    assert.equal(await page.locator('[data-selector-skin][aria-disabled=true]').count(), 0);
    const image = page.locator(`[data-selector-skin="${row.baseSkin}"] [data-native-path="skin_selector_item_container/reward_item/hero_ph"] image`);
    await image.waitFor();
    const href = await image.getAttribute('href');
    assert.ok(href?.startsWith('blob:'), 'Decoded base portrait is mounted');
    await page.screenshot({ path: `${output}/${id}.png` });
    report.galleries.push({ brawlerId: id, cards: await cards.count(), basePortrait: row.baseSkin, allUnlocked: true });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-skin-selector', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-collection');
  }
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
} finally {
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close(); console.log(JSON.stringify(report));
}
