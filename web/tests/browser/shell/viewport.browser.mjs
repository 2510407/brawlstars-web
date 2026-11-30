import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/viewport', timeout: 60000 };
const fixtures = JSON.parse(await readFile(new URL('../../../../research/native/viewport/fixtures.json', import.meta.url), 'utf8'));
const sizes = [[1280, 720], [1440, 900], [1281, 720], [1025, 576], [844, 390], [390, 844]];
const report = { status: 'running', checks: [], devices: [], errors: [], responses: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: sizes[0][0], height: sizes[0][1] } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.responses.push([r.status(), r.url()]); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    const expected = fixtures.cases.find(c => c.device.width === width && c.device.height === height && !c.device.left && !c.device.right)?.result;
    assert.ok(expected, `Missing original ARM64 fixture ${width}x${height}`);
    const actual = await page.locator('.native-home > svg').evaluate(svg => {
      const m = svg.getScreenCTM();
      return { scaleX: m.a, scaleY: m.d, x: m.e, y: m.f, box: svg.viewBox.baseVal.width };
    });
    assert.ok(Math.abs(actual.scaleX - expected.scale) < 1e-6, JSON.stringify({ width, height, actual, expected }));
    assert.ok(Math.abs(actual.scaleY - expected.scale) < 1e-6);
    assert.ok(Math.abs(actual.x) < 1e-5 && Math.abs(actual.y) < 1e-5);
    report.devices.push({ width, height, expected, actual });
    await page.screenshot({ path: `${CONFIG.output}/home-${width}x${height}.png` });
  }
  report.checks.push('Six live browser formats match original ARM64 scale; uniform SVG projection has no ceil-induced letterbox');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('[data-action=club]').click(); await page.waitForSelector('#club-search');
  await page.screenshot({ path: `${CONFIG.output}/club.png` });
  await page.locator('[data-action=club-create]').click(); await page.waitForSelector('#club-name');
  const placement = await page.locator('.native-club > svg > g').evaluate(g => {
    const m = g.transform.baseVal.consolidate().matrix; return [m.a, m.d, m.e, m.f];
  });
  assert.deepEqual(placement, [1, 1, 512, 0]);
  await page.screenshot({ path: `${CONFIG.output}/club-create.png` });
  await page.locator('#club-name').fill('Ritmada');
  await page.setViewportSize({ width: 1281, height: 720 });
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#club-name').inputValue(), 'Ritmada');
  const projection = await page.locator('.native-club > svg').evaluate(svg => {
    const m = svg.getScreenCTM(); return [m.a, m.d];
  });
  const scale = fixtures.cases.find(c => c.device.width === 1281 && c.device.height === 720).result.scale;
  assert.ok(projection.every(value => Math.abs(value - scale) < 1e-6));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForSelector('.native-home');
  await page.locator('[data-action=brawlers]').click(); await page.waitForSelector('#brawler-search');
  await page.locator('#brawler-search').fill('shelly');
  await page.locator('.native-brawler-card:not([hidden])').click(); await page.waitForSelector('.native-brawler-detail');
  await page.screenshot({ path: `${CONFIG.output}/hero.png` });
  report.checks.push('Original lobby actions, Club draft acquisition/resize/back, collection search and hero presentation remain usable');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.responses, []);
  report.status = 'passed';
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  report.checks.forEach(c => console.log(`PASS ${c}`));
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack);
  await writeFile(`${CONFIG.output}/failure.json`, JSON.stringify(report, null, 2));
  throw error;
} finally { await browser.close(); }
