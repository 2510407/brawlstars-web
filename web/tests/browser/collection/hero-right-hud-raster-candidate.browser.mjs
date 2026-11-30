import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const key = 'e4f0f7ad27b71f236a21135091bbd7fe010933d36c3fe1f4d146d04e797da271';
const out = new URL('../../../../research/native/hero-screen-current/stats-composition-current/sprite-raster/candidate-render/', import.meta.url);
const stage = new URL(`../../research/native/hero-screen-current/stats-composition-current/sprite-raster/stage/${key}/assets/native/hero_screen_buddy_hud_right_sprite_raster/${key}/`, new URL("../../", import.meta.url));
const stageFolder = decodeURIComponent(stage.pathname).replace(/^\/(\w:)/, '$1');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => errors.push(`request failed ${request.url()}: ${request.failure()?.errorText}`));
  await page.route(`${base}/__hero_right_hud_raster_candidate`, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent"></body></html>',
  }));
  await page.route(`${base}/assets/native/hero_screen_buddy_hud_right_sprite_raster/${key}/**`, async route => {
    const url = new URL(route.request().url());
    const rel = decodeURIComponent(url.pathname).split(`/hero_screen_buddy_hud_right_sprite_raster/${key}/`)[1];
    if (!rel || rel.split('/').some(part => part === '..')) return route.abort();
    const bytes = await readFile(`${stageFolder}/${rel}`);
    await route.fulfill({ status: 200, contentType: rel.endsWith('.json') ? 'application/json' : 'image/webp', body: bytes });
  });
  await page.goto(`${base}/__hero_right_hud_raster_candidate`);
  const result = await page.evaluate(async key => {
    await import('/src/style.css');
    const { NativeUI } = await import('/src/ui/core/native.ts');
    const response = await fetch(`/assets/native/hero_screen_buddy_hud_right_sprite_raster/${key}/ui.json`);
    if (!response.ok) throw new Error(`derivative graph HTTP ${response.status}`);
    const data = await response.json();
    const native = new NativeUI(data), name = 'hero_screen_buddy_hud_right';
    const bounds = native.sourceBounds(data.exports[name]);
    const width = Math.ceil(bounds[2] - bounds[0]), height = Math.ceil(bounds[3] - bounds[1]);
    const host = document.createElement('div'); host.id = 'hud-raster-candidate';
    host.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px;overflow:visible`;
    host.innerHTML = native.render(width, height, [{ name, x: -bounds[0], y: -bounds[1], scale: 1 }], {}, 'raster-candidate-');
    document.body.append(host);
    const svg = host.querySelector('svg');
    await Promise.all([...svg.querySelectorAll('image')].map(async node => {
      const image = new Image(); image.src = node.getAttribute('href'); await image.decode();
    }));
    await document.fonts.ready;
    return {
      root: name,
      rootId: data.exports[name],
      sourceSha256: data.source.sourceSha256,
      bounds, width, height,
      nodes: svg.querySelectorAll('*').length,
      imageNodes: svg.querySelectorAll('image').length,
      polygonNodes: svg.querySelectorAll('polygon').length,
      texturesEmbedded: svg.querySelectorAll('pattern image').length,
      htmlBytes: new TextEncoder().encode(svg.outerHTML).length,
      imagesDecoded: [...svg.querySelectorAll('image')].length,
    };
  }, key);
  assert.equal(result.rootId, 2333);
  assert.ok(result.imageNodes > 0 && result.imageNodes <= 232);
  assert.equal(result.polygonNodes, 0);
  const png = await page.locator('#hud-raster-candidate').screenshot({ timeout: 15000, omitBackground: true });
  await writeFile(new URL('hud-raster-candidate.png', out), png);
  const environmentWarnings = errors.filter(message =>
    message.includes('ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS')
    || message.includes('[vite] failed to connect to websocket')
    || message.includes('Failed to send error to Vite server'));
  const renderErrors = errors.filter(message => !environmentWarnings.includes(message));
  assert.deepEqual(renderErrors, []);
  const report = {
    status: 'candidate-only-chromium-render-passed',
    base,
    apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
    sourceGraphSha256: 'f74e65470e312e96a34f91ba542ef995ffad27f332efdbc9d1259147c66d4504',
    derivativeKey: key,
    derivativeGraphSha256: '948e9f4ab372bbf1b78ca3ced00d6bfd0fa77f2bb296984c6e900d3528c35a13',
    viewport: result,
    screenshotBytes: png.byteLength,
    errors: renderErrors,
    environmentWarnings,
    scope: 'Real Chrome rendered and captured the sprite-raster candidate alone. Original full SVG was not captured because its prior capture attempts fail/hang; this does not establish visual parity or GPU stability in the full application.',
  };
  await writeFile(new URL('verification.json', out), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
