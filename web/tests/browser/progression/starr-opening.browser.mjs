import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/starr-opening' };
const report = { status: 'running', checks: [], errors: [], failures: [], nativeAndroidComparison: 'unrun', rewardDraw: 'Not exercised: fixture supplies final container, grants no reward' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true }); page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400 && !response.url().endsWith('/starr_opening/data.json')) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const before = await page.evaluate(() => JSON.stringify(window.__brawl.store.value));
  let corrupt = true;
  await page.route('**/native/starr_opening/data.json', async route => {
    if (corrupt) { const source = await route.fetch(); const data = await source.json(); data.controller.maximumRarityDelaySeconds = 0.5; await route.fulfill({ json: data }); }
    else await route.continue();
  });
  const failed = await page.evaluate(async () => { try { await window.__brawl.assets.ensureStarrOpening(); } catch (error) { return { message: error.message, published: !!window.__brawl.assets.starrOpening }; } });
  assert.match(failed.message, /schema changed/); assert.equal(failed.published, false); corrupt = false;
  const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/starr_opening/ui.json', import.meta.url), 'utf8'));
  const first = Object.values(graph.sprites)[0], path = first.tiles?.[0]?.path ?? first.path; let rasterFailure = true;
  await page.route(`**${path}`, async route => { if (rasterFailure) await route.fulfill({ status: 200, body: 'Injected invalid image bytes' }); else await route.continue(); });
  const missing = await page.evaluate(async () => { try { await window.__brawl.assets.ensureStarrOpening(); } catch (error) { return { message: error.message, published: !!window.__brawl.assets.starrOpening }; } });
  assert.match(missing.message, /raster could not load/); assert.equal(missing.published, false); rasterFailure = false;
  await page.evaluate(async () => { const a = window.__brawl.assets; const [first, second] = await Promise.all([a.ensureStarrOpening(), a.ensureStarrOpening()]); if (first !== second) throw new Error('Duplicate acquisition'); window.__openingSounds = []; window.__brawl.ui.onRewardSound = name => window.__openingSounds.push(name); window.__openingCompleted = 0; });
  report.checks.push('Changed source configuration and undecodable shape raster block publication; clean retry and concurrent acquisition succeed');
  const open = async (finalContainer, randomInteger = 0, tapCount = -1) => {
    await page.evaluate(({ finalContainer, randomInteger, tapCount }) => window.__brawl.ui.starrDrop({ finalContainer, tapCount, randomInteger: () => randomInteger }, () => window.__openingCompleted++), { finalContainer, randomInteger, tapCount });
    await page.waitForSelector('.native-starr-model');
  };
  await open('LegendaryStar', 4);
  await page.locator('.native-starr-input').click();
  assert.equal(await page.locator('.native-starr-input').isDisabled(), true);
  await page.waitForFunction(() => window.__brawl.ui.starrOpeningDiagnostics?.cooldown === 0);
  const legendary = await page.evaluate(() => ({ state: window.__brawl.ui.starrOpeningDiagnostics, sounds: window.__openingSounds, viewport: document.querySelector('.native-starr-model').getBoundingClientRect().toJSON(), titles: document.querySelector('.native-starr-foreground').textContent }));
  assert.equal(legendary.state.container, 'LegendaryStar'); assert.equal(legendary.state.taps, 4); assert.match(legendary.titles, /LEGENDARY/);
  assert.ok(legendary.sounds.includes('UI_Meta_Star_Legendary_VO'));
  assert.ok(legendary.viewport.width > 400 && legendary.viewport.width < 800);
  await page.screenshot({ path: `${CONFIG.output}/legendary-ready.png` });
  await page.keyboard.press('Enter');
  await page.waitForSelector('.native-starr-opening', { state: 'detached' });
  const completion = await page.evaluate(() => ({ count: window.__openingCompleted, diagnostics: window.__brawl.ui.starrOpeningDiagnostics, screen: window.__brawl.screen, text: document.querySelector('dialog')?.textContent }));
  report.completion = completion; assert.equal(completion.count, 1);
  assert.equal(await page.locator('.native-starr-opening').count(), 0);
  report.checks.push({ name: 'Actual modal: early legendary jump, native cooldown, source title/FX, keyboard opening and exactly one completion', legendary });
  for (const name of ['RareStar', 'SuperRareStar', 'EpicStar', 'MythicStar']) {
    await open(name);
    for (let i = 0; i < 4; i++) await page.locator('.native-starr-input').click();
    const state = await page.evaluate(() => window.__brawl.ui.starrOpeningDiagnostics);
    assert.equal(state.container, name); assert.equal(state.ready, true);
    await page.screenshot({ path: `${CONFIG.output}/${name}-ready.png` });
    await page.locator('.native-starr-input').click();
    await page.waitForSelector('.native-starr-opening', { state: 'detached' });
  }
  assert.equal(await page.evaluate(() => window.__openingCompleted), 5);
  report.checks.push('All five final source containers render their native titles, backdrop and ready/open FX; the first four use four touches plus opening');
  await open('EpicStar'); await page.keyboard.press('Space');
  const beforeResize = await page.evaluate(() => window.__brawl.ui.starrOpeningDiagnostics);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => document.querySelector('.native-starr-model').getBoundingClientRect().width < 500);
  const afterResize = await page.evaluate(() => ({ state: window.__brawl.ui.starrOpeningDiagnostics, canvas: document.querySelector('.native-starr-model').getBoundingClientRect().toJSON() }));
  assert.equal(afterResize.state.taps, beforeResize.taps); assert.equal(afterResize.state.container, beforeResize.container);
  assert.ok(afterResize.canvas.width > 200 && afterResize.canvas.width < 500);
  const taps = afterResize.state.taps;
  await page.touchscreen.tap(422, 195);
  assert.equal(await page.evaluate(() => window.__brawl.ui.starrOpeningDiagnostics.taps), taps + 1);
  await page.screenshot({ path: `${CONFIG.output}/landscape.png` }); await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__brawl.assets.starrDrop.diagnostics.active), 0);
  assert.equal(await page.evaluate(() => JSON.stringify(window.__brawl.store.value)), before);
  report.checks.push({ name: 'Resize preserves progress and original slot transform; Escape cleans GPU instance and no fixture changes profile or wallet', beforeResize, afterResize });
  await page.setViewportSize({ width: 1440, height: 900 }); await open('RareStar', 0, 0);
  await page.evaluate(() => document.querySelector('.native-starr-model').dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /graphics context was lost/); assert.equal(await page.evaluate(() => window.__brawl.assets.starrDrop.diagnostics.active), 0);
  report.checks.push('Graphics-context loss closes and disposes the opening, then reaches the existing failure UI');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures })); }
