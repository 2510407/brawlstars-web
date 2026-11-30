import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-stroke';
const profileKey = 'brawlstars.dev.profile.v1', archiveKey = 'brawlstars.dev.mapmaker.v1';
const report = { status: 'running', url, fixture: 'Synthetic local profile, source template, real browser pointer/touch events.', cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], bundle: null, android: 'unrun', limits: ['This regression covers modes 0/1/3 with browser pointer coordinates and hold timer delivery. Mode2 movement has separate checks; Android input is unverified.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(key => localStorage.setItem(key, JSON.stringify({ version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false })), profileKey);
    page = await context.newPage(); page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      (item.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && /\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.url) ? report.expectedMediaAborts : report.failedRequests).push(item);
    });
    page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); });
    await page.goto(url); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src'); assert.ok(entry);
    report.bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, url).href)).body()).digest('hex') };
    const before = await page.evaluate(key => localStorage.getItem(key), profileKey);
    const click = async action => { const node = page.locator(`[data-action="${action}"]`).last(); if (touch) await node.tap(); else await node.click(); };
    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Stroke'); await click('mapmaker:confirm');
    const canvas = page.locator('canvas.mapmaker-canvas'); await canvas.waitFor();
    await click('mapmaker:save');
    const original = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.at(-1).rows, archiveKey);
    const bounds = await canvas.boundingBox(); assert.ok(bounds);
    const px = bounds.x+bounds.width/2, py = bounds.y+bounds.height/2;
    const cell = bounds.height/(33*1.08), cx = 10, cy = 16;
    const cdp = touch ? await context.newCDPSession(page) : null;
    const drag = async (offsets, hold = false) => {
      if (touch) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py, id: 0 }] });
        if (hold) await page.waitForTimeout(300);
        for (const offset of offsets) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: px+offset*cell, y: py, id: 0 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(px, py); await page.mouse.down();
        if (hold) await page.waitForTimeout(300);
        for (const offset of offsets) await page.mouse.move(px+offset*cell, py, { steps: 1 });
        await page.mouse.up();
      }
    };
    const savedRows = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.at(-1).rows, archiveKey);
    await click('mapmaker:tile:M'); await drag([4], true); await click('mapmaker:save');
    assert.equal((await savedRows())[cy].slice(cx, cx+5), 'MMMMM', 'one pointer jump fills intermediate cells');
    await click('mapmaker:undo'); await click('mapmaker:save'); assert.deepEqual(await savedRows(), original, 'one undo restores the entire stroke');
    await click('mapmaker:tile:K'); await drag([0.1, 0.2, 0.1, 0]); await click('mapmaker:save');
    assert.equal((await savedRows())[cy][cx], 'K', 'same-cell pointer movement does not rotate repeatedly');
    if (touch) await page.touchscreen.tap(px, py); else await page.mouse.click(px, py);
    await click('mapmaker:save'); assert.equal((await savedRows())[cy][cx], 'U', 'a new click rotates once');
    const beforePan = await savedRows();
    const gridBefore = await page.locator('.mapmaker-cell-grid path').getAttribute('d');
    await drag([4]);
    await page.waitForFunction(before => document.querySelector('.mapmaker-cell-grid path')?.getAttribute('d') !== before, gridBefore);
    await click('mapmaker:save'); assert.deepEqual(await savedRows(), beforePan, 'movement before the hold threshold pans without painting');
    if (touch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py, id: 0 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } else {
      await canvas.evaluate(node => node.addEventListener('pointerdown', event => { node.dataset.testPointerId = String(event.pointerId); }, { once: true }));
      await page.mouse.move(px, py); await page.mouse.down();
      await canvas.evaluate(node => node.releasePointerCapture(Number(node.dataset.testPointerId)));
      await page.mouse.up();
    }
    await page.waitForTimeout(300); await click('mapmaker:save');
    assert.deepEqual(await savedRows(), beforePan, 'capture loss or cancellation does not commit a pending tap or late hold');
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py, id: 0 }] });
    else { await page.mouse.move(px, py); await page.mouse.down(); }
    await page.setViewportSize({ width: width+1, height }); await page.waitForTimeout(300);
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await page.setViewportSize({ width, height }); await click('mapmaker:save');
    assert.deepEqual(await savedRows(), beforePan, 'redraw detaching the canvas cancels a pending gesture before its hold timer fires');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), before);
    const screenshot = `stroke-${width}.png`; await page.screenshot({ path: path.join(output, screenshot) });
    report.cases.push({ width, height, touch, filledSkippedCells: true, oneUndo: true, sameCellStable: true, separateClickCycles: true, panBeforeHold: true, cancelledPendingTap: true, resizeCancelsPendingHold: true, profileUnchanged: true, screenshot, status: 'passed' });
    await page.waitForLoadState('networkidle'); await context.close(); page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2)+'\n'); console.log(JSON.stringify(report, null, 2));
}
