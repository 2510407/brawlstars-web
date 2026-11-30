import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/resource-delivery';
await mkdir(output, { recursive: true });
const manifests = [JSON.parse(await readFile('assets/runtime.json', 'utf8'))];
const files = new Set(manifests.flatMap(manifest => Object.keys(manifest.files)));
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
const report = { status: 'running', errors: [], missing: [], requests: [], scope: 'Local production build; cold browser cache, then ordinary reload. No network/CPU throttling.' };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => {
    window.__deliveryDrawCalls = 0;
    for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      if (!type) continue;
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const original = type.prototype[name]; if (!original) continue;
        type.prototype[name] = function (...args) { window.__deliveryDrawCalls++; return original.apply(this, args); };
      }
    }
  });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.missing.push(`${response.status()} ${response.url()}`); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const requests = new Map(); let bytes = 0, count = 0;
  cdp.on('Network.requestWillBeSent', event => requests.set(event.requestId, event.request.url));
  cdp.on('Network.loadingFinished', event => {
    const url = requests.get(event.requestId); if (!url?.startsWith(base)) return;
    bytes += event.encodedDataLength; count++;
    report.requests.push({ path: new URL(url).pathname, bytes: event.encodedDataLength });
  });
  const coldStart = performance.now();
  await page.goto(base); await page.locator('.native-home').waitFor({ timeout: 90000 });
  report.coldLobby = { bytes, requests: count, readyMs: performance.now() - coldStart };
  report.bundle = await assertCompiledEntry(page);
  await page.waitForTimeout(10000);
  report.coldWithPreload = { bytes, requests: count };
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  const before = bytes, warmStart = performance.now();
  await page.reload(); await page.locator('.native-home').waitFor();
  await page.waitForTimeout(10000);
  report.warmReload = { bytes: bytes - before, readyAndPreloadMs: performance.now() - warmStart };
  for (const { path } of report.requests) {
    if (!path.startsWith('/assets/')) continue;
    if (/\.(?:js|css)$/.test(path)) continue;
    assert.ok(files.has(decodeURIComponent(path.slice('/assets/'.length))), `Resource is outside the install inventory: ${path}`);
    assert.ok(!/\.bin\.(?:gz|zst)$/.test(path), 'Visitors must never download installation archives');
  }
  assert.ok(report.coldWithPreload.bytes < 20_000_000, JSON.stringify(report.coldWithPreload));
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(250);
  const hiddenStart = await page.evaluate(() => window.__deliveryDrawCalls);
  await page.waitForTimeout(250);
  report.hiddenDrawCalls = await page.evaluate(() => window.__deliveryDrawCalls) - hiddenStart;
  assert.equal(report.hiddenDrawCalls, 0, 'The hidden document must stop GPU drawing');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.missing, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify({ ...report, requests: report.requests.length })); }
