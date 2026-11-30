import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const dev = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const candidate = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../../test-results/skin-actors-compiled/', import.meta.url);
await mkdir(output, { recursive: true });
const html = await readFile(new URL('../../../dist/index.html', import.meta.url), 'utf8');
const entry = /src="(\/assets\/index-[\w-]+\.js)"/.exec(html)[1];
const hash = raw => createHash('sha256').update(raw).digest('hex');
const bundle = { path: entry, sha256: hash(await readFile(new URL('../dist' + entry, new URL("../../", import.meta.url)))) };
assert.equal(hash(Buffer.from(await (await fetch(candidate + entry)).arrayBuffer())), bundle.sha256);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const cases = [];
try {
  for (const [kind, base] of [['development', dev], ['compiled', candidate]]) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage(), errors = [], models = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.url().includes('/skin_actors/') && response.url().endsWith('/actor.glb')) models.push({ path: new URL(response.url()).pathname, status: response.status() }); });
    await page.addInitScript(() => {
      localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'bull', music: false, sound: false,
        skinPossession: { sourceBuild: { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88' }, ownedSkinNames: ['BullGuyFootbull'] },
        skinPreferences: { selectedSkinByBrawler: { bull: 'BullGuyFootbull' } } }));
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => raf(() => callback(3000));
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, options) {
        return getContext.call(this, type, /^webgl/.test(type) ? { ...options, preserveDrawingBuffer: true } : options);
      };
    });
    try {
      await page.goto(base); await page.waitForSelector('.native-home', { timeout: 60000 });
      await page.waitForTimeout(100);
      const image = await page.locator('#game').evaluate(async canvas => {
        const readback = document.createElement('canvas'); readback.width = canvas.width; readback.height = canvas.height;
        const ctx = readback.getContext('2d'); ctx.drawImage(canvas, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let painted = 0; for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) painted++;
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
        return { data: canvas.toDataURL('image/png'), painted, pixelSha256: [...digest].map(byte => byte.toString(16).padStart(2, '0')).join(''), width: canvas.width, height: canvas.height };
      });
      const bytes = Buffer.from(image.data.split(',')[1], 'base64'), { painted, pixelSha256, width, height } = image;
      assert.ok(painted > 20000, kind + ' actor did not render');
      assert.equal(models.length, 1); assert.equal(models[0].status, 200); assert.deepEqual(errors, []);
      await writeFile(new URL(kind + '.png', output), bytes);
      cases.push({ kind, base, models, errors, painted, pngSha256: hash(bytes), pixelSha256, width, height });
    } finally { await context.close(); }
  }
  assert.equal(cases[0].pixelSha256, cases[1].pixelSha256, 'compiled source actor framebuffer differs from DEV');
  assert.equal(hash(Buffer.from(await (await fetch(candidate + entry)).arrayBuffer())), bundle.sha256);
  const sources = {};
  for (const name of ['main.ts', 'render/actors/skin-actors.ts', 'render/actors/models.ts', 'render/core/renderer.ts', 'render/actors/combat-intro-actors.ts', 'ui/combat/native-results.ts', 'platform/profile/profile.ts', 'platform/profile/skin-profile.ts', 'platform/profile/equipped-skin.ts'])
    sources[name] = hash(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url))));
  await writeFile(new URL('verification.json', output), JSON.stringify({ status: 'passed', bundle, sources, cases, limits: ['Fixed-clock synthetic account compares compiled/DEV actor framebuffer only; Android parity and selector interactions remain open.'] }, null, 2));
  console.log('Compiled equipped skin matches DEV actor framebuffer exactly.');
} finally { await browser.close(); }
