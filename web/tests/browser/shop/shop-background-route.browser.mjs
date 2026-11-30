import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'web/test-results/shop-background-route-dev'));
const sourceRoot = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const atlas = '/assets/native/shop_theme_miami/60ee9caaf1cda41f9786feaace491be858864f00a20f7f98f4528ec93bbd18df/atlas-0.webp';
const sourceFiles = ['main.ts', 'ui/shell/app.ts', 'ui/shop/shop-background-view.ts', 'ui/lobby/lobby-background-canvas.ts', 'ui/shop/shop-background.ts', 'ui/core/native-background-stage.ts'];
const hash = value => createHash('sha256').update(value).digest('hex');
const runner = await readFile(fileURLToPath(import.meta.url));
const sourceHashes = Object.fromEntries(await Promise.all(sourceFiles.map(async name => [name, hash(await readFile(path.join(sourceRoot, name)))])));
const report = { status: 'running', base, runnerSha256: hash(runner), sourceHashes, checks: [], errors: [], failedResponses: [], expectedFailures: [],
  limits: ['Browser route, animation and GPU resource ownership checks; no FPS gain or full Android pixel parity is claimed.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=default'] });
let induced = false;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) (induced && response.url().endsWith(atlas) ? report.expectedFailures : report.failedResponses).push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(() => {
    const resources = new WeakMap();
    window.__shopResources = resources;
    for (const [create, remove, kind] of [['createTexture', 'deleteTexture', 'textures'], ['createBuffer', 'deleteBuffer', 'buffers'], ['createProgram', 'deleteProgram', 'programs']]) {
      const originalCreate = WebGL2RenderingContext.prototype[create], originalRemove = WebGL2RenderingContext.prototype[remove];
      WebGL2RenderingContext.prototype[create] = function (...args) {
        const value = originalCreate.apply(this, args);
        let state = resources.get(this); if (!state) { state = { textures: new Set(), buffers: new Set(), programs: new Set() }; resources.set(this, state); }
        if (value) state[kind].add(value); return value;
      };
      WebGL2RenderingContext.prototype[remove] = function (value) { resources.get(this)?.[kind].delete(value); return originalRemove.call(this, value); };
    }
  });
  if (process.env.BRAWL_EXPECTED_BUNDLE_SHA) {
    const html = await (await page.request.get(base)).text();
    const entry = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1]; assert.ok(entry);
    report.bundle = { path: entry, sha256: hash(await (await page.request.get(new URL(entry, base).href)).body()) };
    assert.equal(report.bundle.sha256, process.env.BRAWL_EXPECTED_BUNDLE_SHA);
  }
  await page.goto(base);
  await page.waitForSelector('.native-home');
  const open = async () => {
    await page.locator('.native-home [data-action="shop"]').click();
    await page.waitForSelector('.native-shop');
    await page.locator('.native-shop [data-action="shop-tab:Season"]').click();
  };
  const waitCanvas = async () => page.waitForFunction(() => {
    const canvas = document.querySelector('.native-shop .native-backdrop canvas');
    return canvas && canvas.width === innerWidth && canvas.height === innerHeight;
  });
  const rgbaHash = async () => page.evaluate(async () => {
    const canvas = document.querySelector('.native-shop .native-backdrop canvas'), gl = canvas.getContext('webgl2');
    const rgba = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', rgba))].map(x => x.toString(16).padStart(2, '0')).join('');
  });
  await open(); await waitCanvas();
  await page.evaluate(() => { window.__shopCanvas = document.querySelector('.native-shop .native-backdrop canvas'); window.__shopGl = window.__shopCanvas.getContext('webgl2'); });
  report.reducedRgbaSha256 = await rgbaHash();
  if (process.env.BRAWL_EXPECTED_REDUCED_RGBA_SHA) assert.equal(report.reducedRgbaSha256, process.env.BRAWL_EXPECTED_REDUCED_RGBA_SHA);
  await page.screenshot({ path: path.join(output, 'season-gpu-1600x900.png') });
  report.checks.push('GPU replaces source SVG with a stable reduced-motion frame');
  await page.setViewportSize({ width: 1920, height: 900 }); await waitCanvas();
  assert.equal(await page.evaluate(() => window.__shopCanvas === document.querySelector('.native-shop .native-backdrop canvas')), true);
  await page.screenshot({ path: path.join(output, 'season-gpu-1920x900.png') });
  await page.setViewportSize({ width: 1600, height: 900 }); await waitCanvas();
  assert.equal(await rgbaHash(), report.reducedRgbaSha256, 'resize must preserve the exact source frame');
  report.checks.push('Resize preserves the canvas and exact frame when returning to the initial viewport');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(async expected => {
    const canvas = document.querySelector('.native-shop .native-backdrop canvas'), gl = canvas.getContext('webgl2');
    const rgba = new Uint8Array(canvas.width * canvas.height * 4); gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', rgba))].map(x => x.toString(16).padStart(2, '0')).join('');
    return sha !== expected;
  }, report.reducedRgbaSha256, { timeout: 10000, polling: 200 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await rgbaHash(), report.reducedRgbaSha256);
  report.checks.push('Source animation advances; reduced motion restores the exact frame-zero image');
  await page.locator('.native-shop [data-action="shop-tab:Featured"]').click();
  const disposed = await page.evaluate(() => {
    const state = window.__shopResources.get(window.__shopGl);
    return { connected: window.__shopCanvas.isConnected, ...Object.fromEntries(Object.entries(state).map(([name, set]) => [name, set.size])) };
  });
  assert.deepEqual(disposed, { connected: false, textures: 0, buffers: 0, programs: 0 });
  report.disposal = disposed;
  await page.locator('.native-shop [data-action="shop-tab:Season"]').click(); await waitCanvas();
  assert.equal(await page.evaluate(() => window.__shopCanvas === document.querySelector('.native-shop .native-backdrop canvas')), false);
  assert.equal(await rgbaHash(), report.reducedRgbaSha256);
  await page.locator('.native-shop [data-action="lobby"]').click();
  await page.waitForSelector('.native-home');
  assert.equal(await page.locator('[data-shop-background-staging]').count(), 0);
  report.checks.push('Leaving Season releases textures/buffers/programs; reopening starts a new source frame');

  induced = true;
  await page.route(`**${atlas}`, async route => {
    if (route.request().resourceType() === 'fetch') await route.fulfill({ status: 500, body: 'Controlled GPU acquisition failure' });
    else await route.continue();
  });
  await open();
  await page.waitForFunction(() => !document.querySelector('[data-shop-background-staging]'));
  assert.equal(await page.locator('.native-shop .native-backdrop canvas').count(), 0);
  assert.equal(await page.locator('.native-shop .native-backdrop svg').count(), 1);
  await page.locator('.native-shop [data-action="lobby"]').click();
  await page.waitForSelector('.native-home');
  await page.unroute(`**${atlas}`); induced = false;
  await open(); await waitCanvas();
  report.checks.push('GPU acquisition error preserves SVG and navigation; reopening retries successfully');
  await page.evaluate(() => {
    window.__shopLastCanvas = document.querySelector('.native-shop .native-backdrop canvas');
    window.__shopLastGl = window.__shopLastCanvas.getContext('webgl2');
    const main = document.querySelector('#game').getContext('webgl2');
    const extension = main.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('Real context loss extension is required');
    extension.loseContext();
  });
  await page.waitForSelector('.error-screen');
  assert.equal(await page.locator('.native-shop, [data-shop-background-staging]').count(), 0);
  const afterMainFailure = await page.evaluate(() => ({ connected: window.__shopLastCanvas.isConnected,
    ...Object.fromEntries(Object.entries(window.__shopResources.get(window.__shopLastGl)).map(([name, set]) => [name, set.size])) }));
  assert.deepEqual(afterMainFailure, { connected: false, textures: 0, buffers: 0, programs: 0 });
  await page.locator('[data-action="reload"]').click();
  await page.waitForSelector('.native-home');
  report.checks.push('Main graphics-context failure disposes the Shop GPU scene; explicit reload restores Home');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  assert.ok(report.expectedFailures.length > 0);
  for (const [name, expected] of Object.entries(sourceHashes)) assert.equal(hash(await readFile(path.join(sourceRoot, name))), expected);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); throw error; }
finally {
  await writeFile(path.join(output, 'runner.mjs'), runner);
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close(); console.log(JSON.stringify(report));
}
