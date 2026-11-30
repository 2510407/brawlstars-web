import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/ranked-scroll';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = { status: 'running', cases: [], errors: [] };
let page;
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, hasTouch: true });
  page = await context.newPage(); page.setDefaultTimeout(10000);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(url); await page.waitForSelector('.native-home', { timeout: 60000 });
  report.bundle = await assertCompiledEntry(page);
  const profile = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
  await page.locator('.native-home [data-action="ranked"]').click();
  const ranked = page.locator('.native-ranked'), scroll = page.locator('.native-ranked-scroll');
  await page.waitForSelector('.native-ranked[data-ranked-league="silver"]', { timeout: 60000 });
  const box = await scroll.boundingBox(), x = box.width * 0.8, y = box.height * 0.35;
  const input = await context.newCDPSession(page);
  const swipe = async direction => {
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
      await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - direction * 200 * i / 6, y }] });
      await page.waitForTimeout(16);
    }
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
  };
  await swipe(1);
  assert.equal(await ranked.getAttribute('data-ranked-league'), 'gold', 'A short forward swipe must reach an unearned league');
  report.cases.push('short touch swipe above current rank');
  for (const league of ['diamond', 'mythic', 'legendary', 'masters', 'pro']) { await swipe(1); assert.equal(await ranked.getAttribute('data-ranked-league'), league); }
  report.cases.push('touch access through Pro without promotion');
  for (const league of ['masters', 'legendary', 'mythic', 'diamond', 'gold', 'silver', 'bronze']) { await swipe(-1); assert.equal(await ranked.getAttribute('data-ranked-league'), league); }
  report.cases.push('touch return through all lower leagues');
  await page.mouse.move(x, y);
  for (const league of ['silver', 'gold', 'diamond', 'mythic', 'legendary', 'masters', 'pro']) {
    await page.mouse.wheel(0, 100); await page.waitForTimeout(500); assert.equal(await ranked.getAttribute('data-ranked-league'), league);
  }
  report.cases.push('mouse wheel access through all leagues');
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 200, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
  assert.equal(await ranked.getAttribute('data-ranked-league'), 'masters');
  report.cases.push('short mouse drag');
  await page.mouse.wheel(-100, 0); await page.waitForTimeout(500);
  assert.equal(await ranked.getAttribute('data-ranked-league'), 'legendary');
  report.cases.push('horizontal mouse wheel');
  assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), profile);
  assert.deepEqual(report.errors, []); report.status = 'passed';
  await page.screenshot({ path: `${output}/all-leagues-accessible.png` });
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; await page?.screenshot({ path: `${output}/failure.png` }).catch(() => {}); }
finally { await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report)); }
