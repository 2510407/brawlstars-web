import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { waitForNativeArtwork } from '../../support/native-artwork-ready.mjs';

const url = process.env.BRAWL_URL ?? 'http://localhost:5173', output = 'test-results/themed-loading-gpu';
await mkdir(output, { recursive: true });
const report = { status: 'running', url, scope: 'Isolated real AppUI/GPU loading lifecycle; compiled application and native pixels are checked separately.', errors: [] };
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(30000); page.on('pageerror', error => report.errors.push(error.message));
  const requests = []; page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.addInitScript(() => {
    window.gpuStats = { draws: 0, uploads: 0, decoded: 0, closed: 0 };
    for (const [name, counter] of [['drawArrays', 'draws'], ['texImage2D', 'uploads']]) {
      const original = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function (...args) {
        if (this.canvas.dataset.loadingArtwork === 'gpu') window.gpuStats[counter]++;
        return original.apply(this, args);
      };
    }
    const original = window.createImageBitmap;
    window.createImageBitmap = async (...args) => {
      const bitmap = await original(...args), close = bitmap.close.bind(bitmap);
      window.gpuStats.decoded++;
      bitmap.close = () => { window.gpuStats.closed++; close(); };
      return bitmap;
    };
  });
  await page.route('**/__loading-gpu-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><link rel="stylesheet" href="/src/style.css"><div id="native-background"></div><main id="app"></main>' }));
  await page.goto(url + '/__loading-gpu-fixture');
  report.initial = await page.evaluate(async () => {
    const [{ AppUI }, { NativeAssets }, { loadThemedLoading, prepareThemedLoadingArtwork }, { ThemedLoadingCanvas }] = await Promise.all([
      import('/src/ui/shell/app.ts'), import('/src/ui/shell/native-assets.ts'), import('/src/ui/loading/themed-loading.ts'), import('/src/ui/loading/themed-loading-canvas.ts')
    ]);
    const { native } = await loadThemedLoading('Thunderfrogs');
    const assets = { loading: native, state: NativeAssets.prototype.state };
    const ui = new AppUI(document.querySelector('#app'), {}, {}, new Map(), native, assets);
    const images = await prepareThemedLoadingArtwork(native), artwork = await ThemedLoadingCanvas.create(native);
    ui.setLoadingArtwork(artwork); ui.loading(50);
    window.loadingFixture = { ui, artwork, images, native };
    return { backing: [artwork.canvas.width, artwork.canvas.height], active: artwork.active, stats: { ...window.gpuStats } };
  });
  assert.equal(report.initial.active, true);
  assert.deepEqual(report.initial.backing, [1600, 900]);
  assert.equal(report.initial.stats.decoded, 1); assert.equal(report.initial.stats.uploads, 1);
  assert.equal(await page.locator('[data-native-path="loading_screen/@0"]').count(), 0);
  await waitForNativeArtwork(page);
  await page.screenshot({ path: `${output}/1600-loading-50.png` });
  report.progress = await page.evaluate(async () => {
    const { ui, artwork } = window.loadingFixture, canvas = artwork.canvas, before = { ...window.gpuStats };
    ui.loading(70); ui.loading(30);
    await new Promise(resolve => setTimeout(resolve, 80));
    return { sameCanvas: canvas === document.querySelector('[data-loading-artwork="gpu"]'), before, after: { ...window.gpuStats }, percent: document.querySelector('[role="progressbar"]').getAttribute('aria-valuenow') };
  });
  assert.equal(report.progress.sameCanvas, true); assert.equal(report.progress.percent, '70');
  assert.deepEqual(report.progress.after, report.progress.before, 'Progress changes must not decode, upload or redraw static art');

  await page.evaluate(() => Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true }));
  await page.setViewportSize({ width: 1200, height: 450 });
  await page.waitForFunction(() => window.loadingFixture.artwork.canvas.width === 2400);
  report.resize = await page.evaluate(() => {
    const canvas = window.loadingFixture.artwork.canvas, gl = canvas.getContext('webgl2'), edge = new Uint8Array(4);
    gl.readPixels(0, canvas.height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, edge);
    return { backing: [canvas.width, canvas.height], edge: [...edge], error: gl.getError(), percent: document.querySelector('[role="progressbar"]').getAttribute('aria-valuenow') };
  });
  assert.deepEqual(report.resize.backing, [2400, 900]); assert.deepEqual(report.resize.edge, [0, 0, 0, 0]);
  assert.equal(report.resize.error, 0); assert.equal(report.resize.percent, '70');
  await page.screenshot({ path: `${output}/1200-dpr3-loading.png` });

  await page.evaluate(() => {
    const { artwork } = window.loadingFixture;
    window.loadingExtension = artwork.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if (!window.loadingExtension) throw Error('WEBGL_lose_context unavailable');
    window.loadingExtension.loseContext();
  });
  await page.waitForFunction(() => !window.loadingFixture.artwork.active);
  assert.equal(await page.locator('[data-loading-artwork="gpu"]').count(), 0);
  assert.equal(await page.locator('[data-native-path="loading_screen/@0"]').count(), 1);
  await waitForNativeArtwork(page);
  await page.screenshot({ path: `${output}/context-lost-svg.png` });
  const acquisitionBeforeRestore = requests.filter(path => path === '/assets/native/loading_frogs/atlas-0.webp').length;
  await page.evaluate(() => window.loadingExtension.restoreContext());
  await page.waitForFunction(() => window.loadingFixture.artwork.active && document.querySelector('[data-loading-artwork="gpu"]'));
  report.restore = await page.evaluate(() => ({ active: window.loadingFixture.artwork.active, stats: { ...window.gpuStats }, error: window.loadingFixture.artwork.canvas.getContext('webgl2').getError() }));
  assert.equal(report.restore.stats.decoded, 1); assert.equal(report.restore.stats.closed, 0); assert.equal(report.restore.error, 0);
  assert.equal(report.restore.stats.uploads, 2);
  assert.equal(requests.filter(path => path === '/assets/native/loading_frogs/atlas-0.webp').length, acquisitionBeforeRestore);
  assert.equal(await page.locator('[data-native-path="loading_screen/@0"]').count(), 0);

  await page.evaluate(() => { window.loadingFixture.artwork.makeStage = () => { throw Error('injected restore failure'); }; window.loadingExtension.loseContext(); });
  await page.waitForFunction(() => !window.loadingFixture.artwork.active);
  await page.evaluate(() => window.loadingExtension.restoreContext());
  await page.waitForFunction(() => window.gpuStats.closed === 1);
  report.permanentFailure = await page.evaluate(() => {
    const { ui, artwork } = window.loadingFixture; ui.loading(90);
    return { active: artwork.active, stats: { ...window.gpuStats }, percent: document.querySelector('[role="progressbar"]').getAttribute('aria-valuenow') };
  });
  assert.equal(report.permanentFailure.active, false); assert.equal(report.permanentFailure.percent, '90');
  assert.equal(await page.locator('[data-native-path="loading_screen/@0"]').count(), 1);
  report.dispose = await page.evaluate(async () => {
    const { ui, artwork, images } = window.loadingFixture;
    ui.dispose(); ui.dispose(); images.forEach(image => image.removeAttribute('src'));
    const before = { ...window.gpuStats };
    window.dispatchEvent(new Event('resize')); artwork.canvas.dispatchEvent(new Event('webglcontextrestored'));
    await new Promise(resolve => setTimeout(resolve, 80));
    return { before, after: { ...window.gpuStats }, active: artwork.active };
  });
  assert.deepEqual(report.dispose.before, report.dispose.after); assert.equal(report.dispose.after.closed, 1);
  assert.equal(report.dispose.active, false);
  report.sourceHashes = {};
  for (const path of ['src/ui/loading/themed-loading-canvas.ts', 'src/ui/core/native-background-stage.ts', 'src/ui/loading/native-loading.ts', 'src/ui/shell/app.ts']) report.sourceHashes[path] = createHash('sha256').update(await readFile(path)).digest('hex');
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report)); }
