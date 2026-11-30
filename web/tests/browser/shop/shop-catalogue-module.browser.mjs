import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(url);
  await page.waitForFunction(() => !!window.__brawl, { timeout: 120000 });
  await page.evaluate(() => window.__brawl.ui.onAction('shop', ''));
  await page.waitForSelector('.native-shop');
  await page.locator('[data-action="shop-tab:TimeLimited2"]').click();
  await page.waitForSelector('[data-catalogue-select]');
  assert.ok(await page.locator('[data-catalogue-select]').count() <= 20);
  assert.ok(await page.locator('[data-native-path="offer_panel_small"]').count() > 0);
  assert.equal(await page.locator('.native-shop-catalogue-price').count(), 0);
  const first = page.locator('[data-catalogue-select]').first();
  const skin = await first.getAttribute('data-catalogue-select');
  await first.focus();
  await page.keyboard.press('Enter');
  await page.locator(`[data-catalogue-equip="${skin}"]`).waitFor();
  await page.locator(`[data-catalogue-equip="${skin}"]`).focus();
  await page.keyboard.press('Space');
  const scroller = page.locator('[data-catalogue-scroll]');
  await scroller.evaluate(element => {
    element.scrollLeft = Number(element.dataset.cardWidth) * 30;
    element.dispatchEvent(new Event('scroll'));
  });
  await page.waitForTimeout(150);
  assert.ok(await page.locator('[data-catalogue-select], [data-catalogue-equip]').count() <= 20);
  assert.notEqual(await page.locator('[data-catalogue-select]').first().getAttribute('data-catalogue-select'), skin);
  console.log(JSON.stringify({ sourceCards: true, keyboardSelection: true, keyboardEquip: true, virtualizedScroll: true }));
} finally {
  await browser.close();
}
