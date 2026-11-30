import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const base = process.env.BRAWL_DEV_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_PANEL_OUTPUT ? pathToFileURL(resolve(process.env.BRAWL_PANEL_OUTPUT) + sep)
  : new URL('../../../test-results/hero-panel/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const cases = [];
const bundleChecks = [];
const panelPath = 'hero_screen_buddy_hud_right';
try {
  for (const scenario of ['normal', 'initial-gpu-failure', 'crop-unavailable']) {
    const initialFailure = scenario === 'initial-gpu-failure', cropUnavailable = scenario === 'crop-unavailable';
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), errors = [];
    const panelRequests = [];
    page.on('request', request => { if (request.url().includes('hero_screen_buddy_hud_right')) panelRequests.push(new URL(request.url()).pathname); });
    if (cropUnavailable) await page.route('**/hero_screen_buddy_hud_right_panel_crop/**/ui.json', route => route.fulfill({ status: 503, body: 'fixture unavailable' }));
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'warning' && message.text().includes('hero panel')) console.log(message.text()); });
    await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'nita', music: false, sound: false,
      skinPossession: { sourceBuild: { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88' }, ownedSkinNames: ['ShamanPanda'] },
      skinPreferences: { selectedSkinByBrawler: { nita: 'ShamanPanda' } } })));
    await page.goto(base); await page.waitForSelector('.native-home');
    bundleChecks.push(await assertCompiledEntry(page));
    if (initialFailure) await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      let opaque = 0;
      HTMLCanvasElement.prototype.getContext = function (type, options) {
        if (type === 'webgl2' && options?.alpha === false && options?.preserveDrawingBuffer === true && ++opaque === 2) return null;
        return original.apply(this, arguments);
      };
    });
    await page.locator('[data-action=brawlers]').click();
    await page.locator('#brawler-search').fill('nita');
    await page.locator('.native-brawler-card[data-value=nita]').click();
    await page.waitForSelector('.native-brawler-detail');
    assert(panelRequests.some(path => path.includes('_panel_crop/') && path.endsWith('/ui.json')), 'The application must request the compact panel graph');
    const fullAtlasRequested = () => panelRequests.some(path => /hero_screen_buddy_hud_right\//.test(path) && !path.endsWith('/ui.json'));
    const fallback = () => page.evaluate(root => [...document.querySelectorAll(`[data-native-path="${root}/@0"],[data-native-path="${root}/@1"]`)].map(node => node.style.display), panelPath);
    let resize, restored, staticDraws;
    if (initialFailure) {
      assert.equal(await page.locator('#native-hero-panel').count(), 0);
      assert.deepEqual(await fallback(), ['', '']);
    } else {
      await page.waitForSelector('#native-hero-panel:not([hidden]) canvas');
      if (cropUnavailable) assert(fullAtlasRequested(), 'Unavailable compact graph must load the original atlas');
      else {
        assert(panelRequests.some(path => path.includes('_panel_crop/') && path.endsWith('/atlas.png')), 'The compact atlas must actually be loaded: ' + JSON.stringify(panelRequests));
        assert.equal(fullAtlasRequested(), false, 'The normal path must not load the original 4096px panel atlas');
      }
      assert.deepEqual(await fallback(), ['none', 'none']);
      staticDraws = await page.evaluate(async () => {
        const gl = document.querySelector('#native-hero-panel canvas').getContext('webgl2');
        const draw = gl.drawArrays.bind(gl); let calls = 0;
        gl.drawArrays = (...args) => { calls++; return draw(...args); };
        for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
        return calls;
      });
      assert.equal(staticDraws, 0, 'The static panel must not redraw on ordinary animation frames');
      for (const viewport of [{ width: 997, height: 613 }, { width: 1111, height: 701 }]) {
        await page.setViewportSize(viewport);
        await page.waitForFunction(() => {
          const c = document.querySelector('#native-hero-panel canvas');
          return c?.width === Math.round(innerWidth * Math.min(devicePixelRatio, 2)) && c.height === Math.round(innerHeight * Math.min(devicePixelRatio, 2));
        });
        assert.deepEqual(await fallback(), ['none', 'none']);
      }
      resize = await page.evaluate(() => { const c = document.querySelector('#native-hero-panel canvas'); return [c.width, c.height]; });
      await page.evaluate(() => { window.__panelLoss = document.querySelector('#native-hero-panel canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__panelLoss.loseContext(); });
      await page.waitForSelector('#native-hero-panel[hidden]', { state: 'attached' });
      assert.deepEqual(await fallback(), ['', '']);
      await page.evaluate(() => window.__panelLoss.restoreContext());
      await page.waitForSelector('#native-hero-panel:not([hidden]) canvas');
      assert.deepEqual(await fallback(), ['none', 'none']);
      restored = true;
      await page.screenshot({ path: new URL('composed.png', output).pathname.replace(/^\/(\w:)/, '$1') });
    }
    await page.locator('[data-action=select-current]').click(); await page.waitForSelector('.native-home');
    if (!initialFailure) await page.waitForSelector('#native-hero-panel[hidden]', { state: 'attached' });
    assert.deepEqual(errors, []);
    cases.push({ scenario, initialFailure, cropUnavailable, panelRequests, fallback: true, resize, restored, staticDraws, returnedToLobby: true, errors });
    await page.close();
  }
  const sourceHashes = {};
  for (const name of ['main.ts', 'ui/core/native-screens.ts', 'ui/collection/hero-panel.ts', 'ui/collection/hero-panel-overlay.ts', 'ui/collection/hero-right-hud-build.ts', 'ui/collection/hero-panel-crop-build.ts', 'ui/core/native-background-stage.ts', 'ui/lobby/lobby-background-canvas.ts', 'ui/core/native.ts'])
    sourceHashes['src/' + name] = createHash('sha256').update(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url)))).digest('hex');
  await writeFile(new URL('verification.json', output), JSON.stringify({ status: 'passed', base, sourceHashes, cases, bundleChecks,
    runnerSha256: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
    limits: ['Actual application lifecycle and source panel replacement; native color/pixel arithmetic is verified separately.'] }, null, 2));
  console.log('Hero panel composition, resize, context recovery, SVG fallback and return passed.');
} finally { await browser.close(); }
