import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const key = 'e4f0f7ad27b71f236a21135091bbd7fe010933d36c3fe1f4d146d04e797da271';
const out = new URL('../../../../research/native/hero-screen-current/stats-composition-current/sprite-raster/comparison/', import.meta.url);
const stage = new URL(`../../research/native/hero-screen-current/stats-composition-current/sprite-raster/stage/${key}/assets/native/hero_screen_buddy_hud_right_sprite_raster/${key}/`, new URL("../../", import.meta.url));
const stageFolder = decodeURIComponent(new URL(stage).pathname).replace(/^\/(\w:)/, '$1');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--disable-gpu'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 3000, height: 1300 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => errors.push(`request failed ${request.url()}: ${request.failure()?.errorText}`));
  await page.route(`${base}/__hero_right_hud_sprite_comparison`, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent"></body></html>',
  }));
  await page.route(`${base}/assets/native/hero_screen_buddy_hud_right_sprite_raster/${key}/**`, async route => {
    const url = new URL(route.request().url());
    const rel = decodeURIComponent(url.pathname).split(`/hero_screen_buddy_hud_right_sprite_raster/${key}/`)[1];
    if (!rel || rel.split('/').some(part => part === '..')) return route.abort();
    const bytes = await readFile(`${stageFolder}/${rel}`);
    const contentType = rel.endsWith('.json') ? 'application/json' : 'image/webp';
    await route.fulfill({ status: 200, contentType, body: bytes });
  });

  await page.goto(`${base}/__hero_right_hud_sprite_comparison`);
  const result = await page.evaluate(async ({ key }) => {
    await import('/src/style.css');
    const { NativeUI } = await import('/src/ui/core/native.ts');
    const originalPath = '/assets/native/hero_screen_buddy_hud_right/9f54d2067fe07aa6e724b8e8f3c7821b32b24bf4f730b505be48e2094297a9da/ui.json';
    const rasterPath = `/assets/native/hero_screen_buddy_hud_right_sprite_raster/${key}/ui.json`;
    const [originalResponse, rasterResponse] = await Promise.all([fetch(originalPath), fetch(rasterPath)]);
    if (!originalResponse.ok || !rasterResponse.ok) throw new Error(`graph fetch ${originalResponse.status}/${rasterResponse.status}`);
    const [originalData, rasterData] = await Promise.all([originalResponse.json(), rasterResponse.json()]);
    const original = new NativeUI(originalData), raster = new NativeUI(rasterData);
    const name = 'hero_screen_buddy_hud_right';
    const bounds = original.sourceBounds(originalData.exports[name]);
    const width = Math.ceil(bounds[2] - bounds[0]);
    const height = Math.ceil(bounds[3] - bounds[1]);
    const layer = [{ name, x: -bounds[0], y: -bounds[1], scale: 1 }];
    const originalStart = performance.now();
    const originalMarkup = original.render(width, height, layer, {}, 'original-hud-');
    const originalRenderMs = performance.now() - originalStart;
    const rasterStart = performance.now();
    const rasterMarkup = raster.render(width, height, layer, {}, 'raster-hud-');
    const rasterRenderMs = performance.now() - rasterStart;
    const originalHost = document.createElement('div'), rasterHost = document.createElement('div');
    for (const [host, id] of [[originalHost, 'original-hud-host'], [rasterHost, 'raster-hud-host']]) {
      host.id = id;
      host.style.cssText = `position:fixed;top:0;width:${width}px;height:${height}px;overflow:visible`;
      document.body.append(host);
    }
    originalHost.style.left = '0'; rasterHost.style.left = `${width + 16}px`;
    originalHost.innerHTML = originalMarkup; rasterHost.innerHTML = rasterMarkup;
    const originalSvg = originalHost.querySelector('svg'), rasterSvg = rasterHost.querySelector('svg');
    if (!originalSvg || !rasterSvg) throw new Error('NativeUI did not return an SVG root');
    const decodeImages = async root => Promise.all([...root.querySelectorAll('image')].map(async node => {
      const image = new Image(); image.src = node.getAttribute('href'); await image.decode();
    }));
    await Promise.all([decodeImages(originalSvg), decodeImages(rasterSvg), document.fonts.ready]);

    const counts = svg => ({
      nodes: svg.querySelectorAll('*').length,
      polygons: svg.querySelectorAll('polygon').length,
      images: svg.querySelectorAll('image').length,
      uses: svg.querySelectorAll('use').length,
      htmlBytes: new TextEncoder().encode(svg.outerHTML).length,
    });
    window.__hudRasterComparison = {
      width, height, bounds,
      graphSha256: rasterData.source.sourceSha256,
      originalGraphFieldsPreserved: Object.keys(originalData).every(key => key === 'sprites' || JSON.stringify(originalData[key]) === JSON.stringify(rasterData[key])),
      originalCounts: counts(originalSvg), rasterCounts: counts(rasterSvg),
      renderTimeMs: { original: originalRenderMs, raster: rasterRenderMs },
    };
    return true;
  }, { key });

  const scales = [];
  for (const scale of [1, 2]) {
    await page.evaluate(async scale => {
      const { width, height } = window.__hudRasterComparison;
      for (const id of ['original-hud-host', 'raster-hud-host']) {
        const host = document.getElementById(id);
        host.style.width = `${width * scale}px`; host.style.height = `${height * scale}px`;
      }
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, scale);
    const originalPng = await page.locator('#original-hud-host').screenshot({ omitBackground: true });
    const rasterPng = await page.locator('#raster-hud-host').screenshot({ omitBackground: true });
    await Promise.all([
      writeFile(new URL(`original-${scale}x.png`, out), originalPng),
      writeFile(new URL(`raster-${scale}x.png`, out), rasterPng),
    ]);
    const frame = await page.evaluate(async ({ original, raster, scale }) => {
      const image = async data => {
        const element = new Image(); element.src = `data:image/png;base64,${data}`; await element.decode(); return element;
      };
      const [aImage, bImage] = await Promise.all([image(original), image(raster)]);
      if (aImage.width !== bImage.width || aImage.height !== bImage.height) throw new Error('Screenshot dimensions differ');
      const canvas = document.createElement('canvas'); canvas.width = aImage.width; canvas.height = aImage.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const pixels = img => { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, canvas.width, canvas.height).data; };
      const a = pixels(aImage), b = pixels(bImage);
      let changedPixels = 0, maxChannelDelta = 0, totalChannelDelta = 0;
      let changedOver1 = 0, changedOver4 = 0, changedOver16 = 0;
      let sourceAlpha = 0, rasterAlpha = 0, intersection = 0, union = 0;
      for (let i = 0; i < a.length; i += 4) {
        const da = a[i + 3] > 0, db = b[i + 3] > 0;
        if (da) sourceAlpha++; if (db) rasterAlpha++; if (da && db) intersection++; if (da || db) union++;
        let peak = 0;
        for (let c = 0; c < 4; c++) {
          const delta = Math.abs(a[i + c] - b[i + c]);
          totalChannelDelta += delta; peak = Math.max(peak, delta); maxChannelDelta = Math.max(maxChannelDelta, delta);
        }
        if (peak) changedPixels++;
        if (peak > 1) changedOver1++; if (peak > 4) changedOver4++; if (peak > 16) changedOver16++;
      }
      return {
        scale, width: canvas.width, height: canvas.height,
        changedPixels, changedOver1, changedOver4, changedOver16,
        totalPixels: canvas.width * canvas.height,
        maxChannelDelta,
        meanAbsoluteChannelDelta: totalChannelDelta / a.length,
        sourceAlphaPixels: sourceAlpha,
        rasterAlphaPixels: rasterAlpha,
        alphaMaskIoU: union ? intersection / union : 1,
      };
    }, { original: originalPng.toString('base64'), raster: rasterPng.toString('base64'), scale });
    scales.push(frame);
  }
  const browserFacts = await page.evaluate(() => ({
    userAgent: navigator.userAgent,
    devicePixelRatio,
    graphNodeCounts: window.__hudRasterComparison,
  }));
  const testErrors = [...errors];
  assert.deepEqual(testErrors, []);
  assert.equal(browserFacts.graphNodeCounts.originalCounts.images > 0, true);
  assert.equal(browserFacts.graphNodeCounts.rasterCounts.images, 232);
  assert.equal(browserFacts.graphNodeCounts.rasterCounts.polygons, 0);
  const report = {
    status: 'isolated-chromium-raster-comparison-passed',
    base,
    sourceGraphSha256: 'f74e65470e312e96a34f91ba542ef995ffad27f332efdbc9d1259147c66d4504',
    derivativeKey: key,
    derivativeGraphSha256: '948e9f4ab372bbf1b78ca3ced00d6bfd0fa77f2bb296984c6e900d3528c35a13',
    apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
    browser: { userAgent: browserFacts.userAgent, devicePixelRatio: browserFacts.devicePixelRatio },
    viewport: { logicalWidth: browserFacts.graphNodeCounts.width, logicalHeight: browserFacts.graphNodeCounts.height },
    source: browserFacts.graphNodeCounts.originalCounts,
    raster: browserFacts.graphNodeCounts.rasterCounts,
    renderTimeMs: browserFacts.graphNodeCounts.renderTimeMs,
    sourceGraphFieldsPreserved: browserFacts.graphNodeCounts.originalGraphFieldsPreserved,
    comparisons: scales,
    errors: testErrors,
    scope: 'Same NativeUI renderer, same frame-zero graph, atlas triangle SVG versus 2x shape raster images. This measures derivative rasterization only; no runtime Android or application GPU parity claim.',
  };
  await writeFile(new URL('verification.json', out), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
