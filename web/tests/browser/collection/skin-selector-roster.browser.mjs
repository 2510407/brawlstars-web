import assert from 'node:assert/strict';
import { chromium, request } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/skin-selector-roster';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const http = await request.newContext();
const catalogue = await (await http.get(base + '/assets/native/skin_catalogue/d6d79d0fb92448f9157475876dcd1802dcb2b0423582f4c33a5b6a166bf6a885.json')).json();
await http.dispose();
const wanted = process.env.BRAWL_BRAWLERS?.split(',');
const rows = catalogue.roster.filter(row => !wanted || wanted.includes(row.id));
assert.ok(rows.length); if (wanted) assert.equal(rows.length, wanted.length);
await mkdir(output, { recursive: true });
const report = { status: 'running', base, runnerSha256: hash(await readFile(new URL(import.meta.url))), brawlers: [], errors: [] };
for (const row of rows) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(60000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const warnings = [];
  page.on('console', message => {
    if (message.type() === 'warning' && message.text().includes('portrait')) {
      warnings.push(message.text()); console.log(row.id, message.text());
    }
  });
  try {
    await page.addInitScript(id => {
      if (!localStorage.getItem('brawlstars.dev.profile.v1')) localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: id, sound: false, music: false }));
    }, row.id);
    await page.goto(base); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type=module][src]:not([src="/@vite/client"])').first().getAttribute('src');
    const entrySha256 = hash(await (await page.request.get(new URL(entry, base).href)).body());
    if (report.entry) assert.equal(entrySha256, report.entrySha256, 'Application changed during roster verification');
    else Object.assign(report, { entry, entrySha256 });
    await page.locator('[data-action=brawlers]').click();
    await page.locator('#brawler-search').fill(row.id);
    await page.locator(`.native-brawler-card[data-value="${row.id}"]`).click();
    await page.waitForSelector('.native-brawler-detail');
    await page.locator('[data-action=skin-selector]').click();
    const expected = row.skins.filter(skin => !skin.disabled);
    await page.waitForSelector('.native-skin-selector');
    assert.equal(await page.locator('[data-selector-skin]').count(), expected.length);
    assert.equal(await page.locator('[data-selector-skin][aria-disabled=true]').count(), 0);
    await page.waitForFunction(count => document.querySelectorAll('.native-skin-selector [data-native-path="skin_selector_item_container/reward_item/hero_ph"] image').length === count, expected.length);
    const blank = await page.locator('[data-selector-skin]').evaluateAll(async cards => {
      const failed = [];
      for (const card of cards) {
        const href = card.querySelector('[data-native-path="skin_selector_item_container/reward_item/hero_ph"] image')?.getAttribute('href');
        if (!href) { failed.push(card.dataset.selectorSkin); continue; }
        const bitmap = await createImageBitmap(await (await fetch(href)).blob());
        try {
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d');
          context.drawImage(bitmap, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
          if (!pixels.some((value, index) => index % 4 === 3 && value > 0)) failed.push(card.dataset.selectorSkin);
        } finally { bitmap.close(); }
      }
      return failed;
    });
    assert.deepEqual(blank, [], 'Mounted portraits must contain visible pixels');
    await page.screenshot({ path: `${output}/${row.id}.png` });
    const chosen = expected.find(skin => !skin.isBaseSkin);
    if (chosen) {
      const card = page.locator(`[data-selector-skin="${chosen.name}"]`);
      await card.scrollIntoViewIfNeeded(); await card.click();
      await page.waitForSelector('.native-skin-selector', { state: 'detached' });
      await page.waitForFunction(({ id, name }) => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).skinPreferences?.selectedSkinByBrawler[id] === name, { id: row.id, name: chosen.name });
      await page.reload(); await page.waitForSelector('.native-home');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
      assert.equal(saved.skinPreferences.selectedSkinByBrawler[row.id], chosen.name);
      assert.equal(saved.skinPossession, undefined);
    }
    assert.deepEqual(errors, []);
    report.brawlers.push({ id: row.id, portraits: expected.length, equippedAndReloaded: chosen?.name ?? null });
  } catch (error) {
    const portraits = await page.locator('[data-selector-skin]').evaluateAll(cards => cards.map(card => ({
      name: card.dataset.selectorSkin, phase: card.dataset.portraitPhase,
      images: card.querySelectorAll('[data-native-path="skin_selector_item_container/reward_item/hero_ph"] image').length,
    }))).catch(() => []);
    report.errors.push({ id: row.id, error: String(error.stack ?? error), pageErrors: errors, warnings, portraits });
    process.exitCode = 1;
  } finally {
    await browser.close();
    await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  }
}
report.status = report.errors.length ? 'failed' : 'passed';
await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ status: report.status, brawlers: report.brawlers.length, errors: report.errors }));
