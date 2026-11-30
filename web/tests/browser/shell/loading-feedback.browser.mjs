import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/loading-feedback';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.waitForSelector('.native-home', { timeout: 120000 });
  await page.waitForFunction(() => !!window.__brawl?.assets?.brawlerSelector, { timeout: 120000 });
  await page.evaluate(() => {
    window.__brawl.ui.busy('SHORT LOAD');
    setTimeout(() => window.__brawl.ui.busy(), 20);
  });
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.asset-loading').count(), 0);
  await page.evaluate(() => window.__brawl.ui.busy('SLOW LOAD', true));
  await page.waitForSelector('.asset-loading');
  const stable = await page.evaluate(() => {
    const panel = document.querySelector('.asset-loading');
    const focus = document.activeElement;
    window.__brawl.ui.busy('UPDATED LOAD');
    return panel === document.querySelector('.asset-loading') && focus === document.activeElement
      && panel.querySelector('h2').textContent === 'UPDATED LOAD';
  });
  assert.equal(stable, true);
  await page.evaluate(() => window.__brawl.ui.busy());
  await page.evaluate(() => {
    window.loadingPanels = 0;
    window.loadingObserver = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches('.asset-loading') || node.querySelector('.asset-loading'))) window.loadingPanels++;
      }
    });
    window.loadingObserver.observe(document.querySelector('#app'), { childList: true, subtree: true });
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator('.native-home [data-action="brawlers"]').click();
    await page.waitForSelector('.native-collection');
    await page.locator('.native-collection [data-action="close"]').first().click();
    await page.waitForSelector('.native-home');
  }
  assert.equal(await page.evaluate(() => window.loadingPanels), 0);
  await page.evaluate(() => {
    window.loadingObserver.disconnect();
    window.__brawl.ui.busy('CANCELLED LOAD');
    window.__brawl.ui.close();
  });
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.asset-loading').count(), 0);
  assert.deepEqual(errors, []);
  await writeFile(`${output}/verification.json`, JSON.stringify({ status: 'passed', scope: 'DEV loading delay, stable progress controls, preloaded collection reentry, close cleanup', errors }, null, 2));
  console.log('PASS loading feedback, stable controls, cached navigation, and cleanup');
} finally { await browser.close(); }
