import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'web/test-results/shop-background-native-dev'));
const sourceRoot = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles = ['ui/shop/shop-background.ts', 'ui/shop/native-shop.ts'];
const sourceHashes = Object.fromEntries(await Promise.all(sourceFiles.map(async name => [name, hash(await readFile(path.join(sourceRoot, name)))])));
const runner = await readFile(fileURLToPath(import.meta.url));
const report = { status: 'running', base, sourceHashes, runnerSha256: hash(runner), checks: [], errors: [], failedResponses: [],
  limits: ['Background placement and local navigation; full Shop native pixel parity and effective rotation remain open.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(`${response.status()} ${response.url()}`); });
  if (process.env.BRAWL_EXPECTED_BUNDLE_SHA) {
    const html = await (await page.request.get(base)).text();
    const entry = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
    assert.ok(entry);
    const bytes = await (await page.request.get(new URL(entry, base).href)).body();
    report.bundle = { path: entry, sha256: hash(bytes) };
    assert.equal(report.bundle.sha256, process.env.BRAWL_EXPECTED_BUNDLE_SHA);
  }
  await page.goto(base);
  await page.waitForSelector('.native-home');
  await page.locator('[data-action="shop"]').click();
  await page.waitForSelector('.native-shop');
  await page.locator('[data-action="shop-tab:Season"]').click();
  await page.waitForFunction(() => document.querySelector('.native-shop .native-backdrop [data-native-path="theme_popup_bg"]'));
  const native = JSON.parse(await readFile(path.join(ROOT, 'research/native/android-target-observation/root-shop-controller-20261129/geometry-complete.json'), 'utf8'));
  const expected = [1.5625, 0, 0, 1.5625,
    (native.selectedContext.affineValues[4] + native.slot.object.affineValues[4]) * 1.5625,
    (native.selectedContext.affineValues[5] + native.slot.object.affineValues[5]) * 1.5625];
  await page.waitForFunction(expected => {
    const node = document.querySelector('.native-shop .native-backdrop [data-native-path="theme_popup_bg"]');
    const m = node?.getScreenCTM();
    return m && [m.a, m.b, m.c, m.d, m.e, m.f].every((value, i) => Math.abs(value - expected[i]) < 0.001);
  }, expected, { timeout: 30000 });
  const placement = await page.locator('.native-shop .native-backdrop [data-native-path="theme_popup_bg"]').evaluate(node => {
    const matrix = node.getScreenCTM();
    return [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f];
  });
  assert.ok(placement.every((value, i) => Math.abs(value - expected[i]) < 0.001), `Background differs from measured source matrix: ${placement}`);
  report.placement = placement;
  report.expected = expected;
  await page.screenshot({ path: path.join(output, 'season-1600x900.png') });
  report.checks.push('Season source background retains native unit scale and measured screen origin');
  await page.locator('[data-action="shop-tab:Featured"]').click();
  assert.equal(await page.locator('.native-shop .native-backdrop [data-native-path="theme_popup_bg"]').count(), 0);
  await page.locator('[data-action="shop-tab:Season"]').click();
  assert.equal(await page.locator('.native-shop .native-backdrop [data-native-path="theme_popup_bg"]').count(), 1);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.waitForFunction(() => Math.abs(document.querySelector('.native-shop .native-backdrop svg')?.getBoundingClientRect().width - 1920) < 1);
  await page.screenshot({ path: path.join(output, 'season-1920x900.png') });
  await page.locator('.native-shop [data-action="lobby"]').click();
  await page.waitForSelector('.native-home');
  assert.equal(await page.locator('.native-shop').count(), 0);
  report.checks.push('Tab change, reopen, resize and Home navigation succeed');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  for (const [name, expectedHash] of Object.entries(sourceHashes)) assert.equal(hash(await readFile(path.join(sourceRoot, name))), expectedHash);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error); throw error;
} finally {
  await writeFile(path.join(output, 'runner.mjs'), runner);
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
  console.log(JSON.stringify(report));
}
