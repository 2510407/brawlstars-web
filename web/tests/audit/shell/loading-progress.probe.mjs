import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { waitForNativeArtwork } from '../../support/native-artwork-ready.mjs';

const url = process.env.BRAWL_URL ?? 'http://localhost:5173';
const output = 'test-results/loading-progress-probe';
await mkdir(output, { recursive: true });
const report = { status: 'running', url, errors: [], cases: [], scope: 'DEV AppUI and original loading graph; controlled provider updates, not Android or compiled-entry parity.' };
const browser = await chromium.launch({ executablePath: process.env.BRAWL_BROWSER_EXECUTABLE, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.route('**/__loading-progress-probe', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>@font-face{font-family:Lilita;src:url(/assets/font.ttf)}body{margin:0;background:black}</style><main id="root"></main>' }));
  await page.goto(url + '/__loading-progress-probe');
  await page.evaluate(async () => {
    const [{ AppUI }, { NativeAssets }, { loadThemedLoading }] = await Promise.all([
      import('/src/ui/shell/app.ts'), import('/src/ui/shell/native-assets.ts'), import('/src/ui/loading/themed-loading.ts')
    ]);
    const { native } = await loadThemedLoading('Thunderfrogs');
    const assets = { loading: native, state: NativeAssets.prototype.state };
    window.progressUI = new AppUI(document.querySelector('#root'), {}, {}, new Map(), native, assets);
    await document.fonts.load('44px Lilita');
    window.progressUI.loading(80);
    await Promise.all([...document.images].map(image => image.decode()));
    const textures = [...document.querySelectorAll('svg image')].map(image => image.getAttribute('href') ?? image.getAttribute('xlink:href'));
    await Promise.all(textures.map(path => new Promise((resolve, reject) => { const image = new Image(); image.onload = resolve; image.onerror = reject; image.src = path; })));
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const before = await page.screenshot({ path: `${output}/80-before.png` });
  for (const value of [20, -5, 79.9]) {
    await page.evaluate(value => window.progressUI.loading(value), value);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.equal(await page.locator('[role="progressbar"]').getAttribute('aria-valuenow'), '80');
    assert.equal(await page.locator('[data-native-path="loading_screen/loading_bar/text"]').textContent(), '80%');
    const after = await page.screenshot({ path: `${output}/after-${value}.png` });
    assert.ok(before.equals(after), `Displayed artwork changed after regressive progress ${value}`);
    report.cases.push({ input: value, percent: 80, identicalScreenshotBytes: true });
  }
  await page.evaluate(() => window.progressUI.loading(100));
  assert.equal(await page.locator('[role="progressbar"]').getAttribute('aria-valuenow'), '100');
  await waitForNativeArtwork(page);
  await page.screenshot({ path: `${output}/100-complete.png` });
  report.sourceHashes = {};
  for (const path of ['src/ui/loading/loading-progress.ts', 'src/ui/loading/native-loading.ts', 'src/ui/shell/app.ts']) report.sourceHashes[path] = createHash('sha256').update(await readFile(path)).digest('hex');
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report)); }
