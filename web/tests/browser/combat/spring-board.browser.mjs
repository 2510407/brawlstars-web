import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/spring-board';
const source = JSON.parse(await readFile(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const catalogue = source.catalogue, environment = catalogue.environments[0];
const rows = catalogue.templates[environment.template].rows.map(row => [...row]);
const codes = 'KUHPLOGZ';
const y = Math.floor(rows.length / 2) - 2;
for (let n = 0; n < codes.length; n++) {
  const x = 2 + n * 2;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    assert.ok(rows[y + dy]?.[x + dx] !== undefined && !/[0-9]/.test(rows[y + dy][x + dx]), 'fixture must preserve source spawns');
    rows[y + dy][x + dx] = '.';
  }
  rows[y][x] = codes[n];
}
const record = { id: 'spring-source-fixture', name: 'Spring poses', environment: environment.key, rows: rows.map(row => row.join('')) };
const archive = { version: 1, build: catalogue.source.build.sha, templates: catalogue.source.csvSha256['csv_logic/map_templates.csv'], records: [record] };
const profileKey = 'brawlstars.dev.profile.v1', archiveKey = 'brawlstars.dev.mapmaker.v1';
const report = { status: 'running', url, fixture: 'Synthetic local archive with eight native byte orientations in an APK template; no account state.', cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], bundle: null, android: 'unrun', limits: ['Browser loading and archive lifecycle only; CPU tests inspect matrices. Screenshots are not Android pixel comparisons.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(({ profileKey, archiveKey, archive }) => {
      localStorage.setItem(profileKey, JSON.stringify({ version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false }));
      localStorage.setItem(archiveKey, JSON.stringify(archive));
    }, { profileKey, archiveKey, archive });
    page = await context.newPage(); page.setDefaultTimeout(60000);
    const models = new Set();
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      (item.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && /\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.url) ? report.expectedMediaAborts : report.failedRequests).push(item);
    });
    page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); if (response.url().endsWith('/models/spring_renamed_board.glb') && response.ok()) models.add(response.url()); });
    await page.goto(url); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    assert.ok(entry, 'compiled app required');
    report.bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, url).href)).body()).digest('hex') };
    const before = await page.evaluate(key => localStorage.getItem(key), profileKey);
    const click = async action => { const target = page.locator(`[data-action="${action}"]`).last(); if (touch) await target.tap(); else await target.click(); };
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click(`mapmaker:open:${record.id}`); await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"] canvas.mapmaker-canvas');
    await page.waitForLoadState('networkidle');
    assert.equal(models.size, 1, 'source SpringBoard model is loaded');
    const screenshot = `spring-${width}.png`; await page.screenshot({ path: path.join(output, screenshot) });
    await click('mapmaker:save');
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records[0], archiveKey);
    assert.deepEqual(saved.rows, record.rows, 'eight encoded orientations survive save');
    const springButton = page.locator('[data-action="mapmaker:tile:K"]');
    assert.equal(await springButton.locator('image[href^="data:image/png"]').count(), 1, 'SpringBoard palette uses source geometry');
    await click('mapmaker:tile:K');
    const bounds = await page.locator('canvas.mapmaker-canvas').boundingBox(); assert.ok(bounds);
    const px = bounds.x + bounds.width/2, py = bounds.y + bounds.height/2;
    const cx = Math.floor(record.rows[0].length/2), cy = Math.floor(record.rows.length/2);
    for (const code of codes) {
      if (touch) await page.touchscreen.tap(px, py); else await page.mouse.click(px, py);
      await click('mapmaker:save');
      await page.waitForFunction(({ key, cx, cy, code }) => JSON.parse(localStorage.getItem(key)).records[0].rows[cy][cx] === code, { key: archiveKey, cx, cy, code });
    }
    await click('mapmaker:undo'); await click('mapmaker:save');
    await page.waitForFunction(({ key, cx, cy }) => JSON.parse(localStorage.getItem(key)).records[0].rows[cy][cx] === 'G', { key: archiveKey, cx, cy });
    await click('mapmaker:quit'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click(`mapmaker:open:${record.id}`); await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"] canvas.mapmaker-canvas');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), before);
    report.cases.push({ width, height, touch, orientations: codes, sourceModelLoaded: true, paintedCycle: codes, undo: true, saveAndReopen: true, profileUnchanged: true, screenshot, status: 'passed' });
    await page.waitForLoadState('networkidle'); await context.close(); page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
}
