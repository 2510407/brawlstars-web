import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-specials';
const profile = 'brawlstars.dev.profile.v1', archive = 'brawlstars.dev.mapmaker.v1';
const report = { status: 'running', url, fixture: 'Synthetic local profile and edited APK template; no account or remote maps.', cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], screenshots: [], bundle: null, android: 'unrun' };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(key => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false })); }, profile);
    page = await context.newPage(); page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      (item.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && /\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.url) ? report.expectedMediaAborts : report.failedRequests).push(item);
    });
    page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); });
    await page.goto(url); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"],script[type="module"][src^="/src/main.ts"]').getAttribute('src');
    report.bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, url).href)).body()).digest('hex') };
    const before = await page.evaluate(key => localStorage.getItem(key), profile);
    const click = async action => { const node = page.locator(`[data-action="${action}"]`).last(); if (touch) await node.tap(); else await node.click(); };
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Source objects'); await click('mapmaker:confirm');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"] canvas.mapmaker-canvas');
    const canvas = page.locator('canvas.mapmaker-canvas'), bounds = await canvas.boundingBox(); assert.ok(bounds);
    const cell = bounds.height / (33 * 1.08), x = 10, y = 16;
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const paint = async (px, py) => { if (touch) await page.touchscreen.tap(px, py); else await page.mouse.click(px, py); };
    let animated = false;
    for (const code of ['c', 'd', 'e', 'f', 'y']) {
      await click('mapmaker:tile:.'); await paint(point.x, point.y); await paint(point.x + 3*cell, point.y);
      const button = page.locator(`[data-action="mapmaker:tile:${code}"]`);
      assert.equal(await button.count(), 1);
      assert.equal(await button.locator('image[href^="data:image/png"]').count(), 1, 'source model has a palette image');
      await click(`mapmaker:tile:${code}`); await paint(point.x, point.y);
      if (code !== 'y') await paint(point.x + 3*cell, point.y);
      await click('mapmaker:save');
      await page.waitForFunction(({ key, code, x, y }) => JSON.parse(localStorage.getItem(key) ?? 'null')?.records.at(-1)?.rows[y][x] === code, { key: archive, code, x, y });
      const rows = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.at(-1).rows, archive);
      assert.equal(rows[y][x+1], '.'); assert.equal(rows[y+1][x], '.'); assert.equal(rows[y+1][x+1], '.');
      if (code === 'c') {
        const a = await canvas.screenshot(); await page.waitForTimeout(400); const b = await canvas.screenshot();
        assert.notDeepEqual(a, b, 'source animated texture advances while the editor is idle'); animated = true;
      }
    }
    const shot = `specials-${width}.png`; await page.screenshot({ path: path.join(output, shot) }); report.screenshots.push(shot);
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.at(-1), archive);
    await click('mapmaker:quit'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click(`mapmaker:open:${saved.id}`); await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]');
    await click('mapmaker:tile:.'); await paint(point.x + cell, point.y);
    await click('mapmaker:save');
    await page.waitForFunction(({ key, x, y }) => JSON.parse(localStorage.getItem(key)).records.at(-1).rows[y][x] === '.', { key: archive, x, y });
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profile), before);
    await click('mapmaker:quit'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await page.waitForLoadState('networkidle');
    await page.reload(); await page.waitForSelector('.native-home'); await click('menu'); await click('mapmaker');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    assert.equal(await page.locator(`[data-action="mapmaker:open:${saved.id}"]`).count(), 1);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profile), before);
    report.cases.push({ width, height, touch, status: 'passed', objects: 5, animated, sourceModelThumbnails: true, serializedAnchors: true, companionsOpen: true, reopenAndEraseCompanion: true, reload: true, profileUnchanged: true });
    await page.waitForLoadState('networkidle'); await context.close(); page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
}
