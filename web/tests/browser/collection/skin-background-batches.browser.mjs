import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = new URL('../../../test-results/skin-background-batches/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const errors = [], samples = [];
try {
  const discovery = await browser.newPage();
  await discovery.route(base + '/__skin-backgrounds', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
  await discovery.goto(base + '/__skin-backgrounds');
  const fixtures = await discovery.evaluate(async () => {
    const { SKIN_ACTOR_PACKAGES } = await import('/src/render/actors/skin-actor-packages.ts');
    const { loadHeroBackground } = await import('/src/ui/collection/hero-background.ts');
    const scenes = new Map();
    for (const skin of [undefined, ...Object.keys(SKIN_ACTOR_PACKAGES).filter(id => SKIN_ACTOR_PACKAGES[id].brawlerId)]) {
      const { data, root } = await loadHeroBackground(skin);
      const key = data.source.source;
      if (!scenes.has(key)) scenes.set(key, { source: key, skin, root, sourceSha256: data.source.sourceSha256, skins: [] });
      if (skin) scenes.get(key).skins.push(skin);
    }
    return [...scenes.values()];
  });
  await discovery.close();
  assert.ok(fixtures.length >= 13);
  for (const fixture of fixtures) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    page.on('pageerror', error => errors.push(error.message));
    await page.route(base + '/__skin-backgrounds', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
    await page.goto(base + '/__skin-backgrounds');
    const sample = await page.evaluate(async fixture => {
      const { loadHeroBackground } = await import('/src/ui/collection/hero-background.ts');
      const { LobbyBackgroundCanvas } = await import('/src/ui/lobby/lobby-background-canvas.ts');
      const source = await loadHeroBackground(fixture.skin), failures = [];
      const host = document.createElement('div'); host.style = 'position:fixed;inset:0'; document.body.append(host);
      const owner = await LobbyBackgroundCanvas.create(host, source.data, source.root, error => failures.push(error.message), 'screen-center');
      window.__backgroundFixture = owner;
      owner.update(0, true, false, false);
      const canvas = host.querySelector('canvas'), gl = canvas.getContext('webgl2'), frames = [];
      for (const time of [0, 500, 2000, 9000]) {
        owner.update(time, false, false, false);
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))].map(n => n.toString(16).padStart(2, '0')).join('');
        let painted = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] || pixels[i + 1] || pixels[i + 2]) painted++;
        frames.push({ time, sha256: hash, paintedPixels: painted, error: gl.getError() });
      }
      return { ...fixture, width: canvas.width, height: canvas.height, failures, frames };
    }, fixture);
    assert.deepEqual(sample.failures, [], fixture.source);
    assert.ok(sample.frames.every(frame => frame.error === 0 && frame.paintedPixels > 10000), fixture.source);
    const filename = fixture.source.split('/').pop().replace('.sc', '.png');
    await page.screenshot({ path: new URL(filename, output).pathname.replace(/^\/(\w:)/, '$1') });
    await page.setViewportSize({ width: 1920, height: 900 });
    sample.wide = await page.evaluate(() => {
      window.__backgroundFixture.update(10000, false, false, false);
      const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2');
      return { width: canvas.width, height: canvas.height, error: gl.getError() };
    });
    assert.equal(sample.wide.width, 1920); assert.equal(sample.wide.height, 900); assert.equal(sample.wide.error, 0);
    await page.evaluate(() => window.__backgroundFixture.dispose());
    await page.close(); samples.push(sample);
  }
  assert.deepEqual(errors, []);
  const sources = {};
  for (const name of ['ui/collection/hero-background.ts', 'ui/collection/hero-background-build.ts', 'ui/lobby/lobby-background-canvas.ts', 'ui/core/native-background-stage.ts'])
    sources[name] = createHash('sha256').update(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url)))).digest('hex');
  await writeFile(new URL('verification.json', output), JSON.stringify({ status: 'passed', base, sources, samples, errors,
    scope: 'Published campaign acquisition, real GPU playback and wider viewport; native Android pixel parity remains separate.' }, null, 2));
  console.log(`Passed ${samples.length} native campaign background scenes.`);
} finally { await browser.close(); }
