import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/shop-pass-live-20261128';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const receipt = JSON.parse(await readFile(new URL('../../../../research/native/verified-shop-pass-release.json', import.meta.url)));
const report = { status: 'running', base, expectedBundle: receipt.bundle, errors: [], failedResponses: [],
  runnerSha256: sha(await readFile(new URL(import.meta.url))),
  scope: 'Activation smoke of the identical archived bundle and six source images, not a native pixel comparison or a performance benchmark.' };
await mkdir(output);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(response.url()); });
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'colt', music: false, sound: false })));
  const started = Date.now();
  await page.goto(base); await page.waitForSelector('.native-home');
  report.appReadyMs = Date.now() - started;
  const path = await page.locator('script[type=module][src]').first().getAttribute('src');
  report.bundle = { path, sha256: sha(await (await page.request.get(new URL(path, base).href)).body()) };
  assert.deepEqual(report.bundle, receipt.bundle);
  const opened = Date.now();
  await page.locator('[data-action=shop]').click();
  await page.waitForSelector('.native-shop');
  await page.locator('[data-action="shop-tab:Season"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]').length === 6);
  report.passPortraitReadyMs = Date.now() - opened;
  report.portraits = await page.evaluate(async () => Promise.all([...document.querySelectorAll('.native-shop-pass-banner image[href^="blob:"]')].map(async image => {
    const bitmap = await createImageBitmap(await (await fetch(image.getAttribute('href'))).blob());
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0); bitmap.close();
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let alphaPixels = 0; for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) alphaPixels++;
    return { path: image.closest('[data-native-path]').getAttribute('data-native-path'), width: canvas.width, height: canvas.height, alphaPixels };
  })));
  assert.equal(report.portraits.length, 6);
  assert.ok(report.portraits.every(image => image.alphaPixels > 0));
  await page.screenshot({ path: output + '/live-pass.png' });
  await page.locator('.native-shop [data-action=close]').click();
  await page.waitForSelector('.native-home');
  assert.equal(await page.locator('.native-shop').count(), 0);
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error); throw error;
} finally {
  await browser.close();
  await writeFile(output + '/runner.mjs', await readFile(new URL(import.meta.url)));
  await writeFile(output + '/verification.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
