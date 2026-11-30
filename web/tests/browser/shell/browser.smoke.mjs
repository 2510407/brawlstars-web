import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results', timeout: 60000 };

await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
let page;
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await context.newPage();
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home', { timeout: CONFIG.timeout });
  assert.ok(await page.locator('[data-native-path]').count() > 100);
  await page.locator('[data-action=brawlers]').click();
  await page.waitForSelector('.native-collection');
  assert.equal(await page.locator('.native-brawler-card').count(), 111);
  await page.locator('[data-action=close]').click();
  await page.locator('[data-action=play]').click();
  await page.waitForSelector('.match-screen');
  const before = await page.evaluate(() => window.__brawl.match.player.y);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(600);
  await page.keyboard.up('KeyW');
  assert.ok(await page.evaluate(() => window.__brawl.match.player.y) < before);
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]');
  assert.equal(await page.evaluate(() => window.__brawl.paused), true);
  const pausedTime = await page.evaluate(() => window.__brawl.match.time);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__brawl.match.time), pausedTime);
  await page.locator('[data-action=exit]').click();
  await page.waitForSelector('.native-home');
  await page.screenshot({ path: `${CONFIG.output}/native-lobby.png`, timeout: 15000 });
  console.log('PASS native lobby, collection, match start, keyboard movement, pause, exit');

  const touchContext = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const touch = await touchContext.newPage();
  touch.setDefaultTimeout(CONFIG.timeout);
  touch.on('pageerror', error => errors.push(error.message));
  await touch.goto(CONFIG.url);
  await touch.waitForSelector('.native-home', { timeout: CONFIG.timeout });
  await touch.locator('[data-action=play]').tap();
  await touch.waitForSelector('.match-screen');
  const touchBefore = await touch.evaluate(() => window.__brawl.match.player.y);
  const cdp = await touch.context().newCDPSession(touch);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 85, y: 300, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 85, y: 220, id: 1 }] });
  await touch.waitForTimeout(450);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(await touch.evaluate(() => window.__brawl.match.player.y) < touchBefore);
  await touch.screenshot({ path: `${CONFIG.output}/touch-match.png`, timeout: 15000 });
  console.log('PASS touch launch and joystick movement at 844x390');
  assert.deepEqual(errors, []);
  console.log('PASS no uncaught browser errors');
} catch (error) {
  await page?.screenshot({ path: `${CONFIG.output}/smoke-failure.png` }).catch(() => {});
  const state = await page?.evaluate(() => ({ text: document.body.innerText, screen: window.__brawl?.screen, audio: window.__brawl?.audio.studio.diagnostics })).catch(() => null);
  await writeFile(`${CONFIG.output}/smoke-failure.json`, JSON.stringify({ status: 'failed', error: String(error.stack ?? error), errors, state }, null, 2));
  throw error;
} finally {
  await browser.close();
}
