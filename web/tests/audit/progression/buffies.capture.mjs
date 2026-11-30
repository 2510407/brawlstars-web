import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const browser = await chromium.launch();
await mkdir('test-results/buffies', { recursive: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto('http://127.0.0.1:5173'); await page.waitForSelector('.native-home');
  await page.locator('[data-action=buffies]').click(); await page.waitForSelector('.native-buffies-info');
  await page.waitForTimeout(500); await page.screenshot({ path: 'test-results/buffies/locked.png' });
  await page.locator('[data-action=buffies-info-close]').click();
  await page.evaluate(() => { window.__brawl.store.value.trophies.shelly = 1000; window.__brawl.store.save(); window.__brawl.ui.resize(window.__brawl.match?.arena); });
  await page.locator('[data-action=buffies]').click(); await page.waitForSelector('.native-buffies-tabs');
  await page.screenshot({ path: 'test-results/buffies/shop-first.png' });
  await page.locator('[data-action="buffies-card:SpawnerDude_Buddy_Gadgets"]').click();
  await page.screenshot({ path: 'test-results/buffies/tooltip.png' });
  await page.keyboard.press('Escape');
  await page.locator('[data-action=buffies-info]').click(); await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/buffies/info.png' });
  await writeFile('test-results/buffies/capture.json', JSON.stringify({ errors }, null, 2));
} finally { await browser.close(); }
