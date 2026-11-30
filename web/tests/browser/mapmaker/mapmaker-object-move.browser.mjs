import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-object-move';
const profileKey = 'brawlstars.dev.profile.v1', archiveKey = 'brawlstars.dev.mapmaker.v1';
const anchorCell = { x: 10, y: 16 }, companionCell = { x: 11, y: 17 }, targetCell = { x: 15, y: 17 };
const report = {
  status: 'running', url,
  fixture: 'Synthetic local profile and the source default Gem Grab template, 33 high by 21 wide. Real pointer and touch events.',
  cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], bundle: null, android: 'unrun',
  limits: [
    'Archive rows and the editor canvas are the oracle. No app session or renderer probe.',
    'The ghost is exercised by pointer moves. The committed cursor cell, not a pixel sample, proves the drop.',
    'Hold delivery is the browser timer. Android input was not compared.',
  ],
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
const withCell = (rows, x, y, code) => rows.map((row, index) => index === y ? row.slice(0, x) + code + row.slice(x + 1) : row);
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.addInitScript(key => localStorage.setItem(key, JSON.stringify({ version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', trophies: { shelly: 10 }, wins: 0, played: 0, history: [], sound: false, music: false })), profileKey);
    page = await context.newPage(); page.setDefaultTimeout(60000);
    const cdp = await context.newCDPSession(page);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      (item.error === 'net::ERR_ABORTED' && request.resourceType() === 'media' && /\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(item.url) ? report.expectedMediaAborts : report.failedRequests).push(item);
    });
    page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); });
    await page.goto(url); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    assert.ok(entry, 'compiled bundle script is missing');
    const sha256 = createHash('sha256').update(await (await page.request.get(new URL(entry, url).href)).body()).digest('hex');
    assert.match(sha256, /^[a-f0-9]{64}$/);
    if (!report.bundle) report.bundle = { path: entry, sha256 };
    else assert.deepEqual(report.bundle, { path: entry, sha256 });
    const profileBefore = await page.evaluate(key => localStorage.getItem(key), profileKey);
    const click = async action => { const node = page.locator(`[data-action="${action}"]`).last(); if (touch) await node.tap(); else await node.click(); };
    const readArchive = () => page.evaluate(key => localStorage.getItem(key), archiveKey);
    const readRows = async () => {
      const rows = JSON.parse(await readArchive()).records.at(-1).rows;
      assert.ok(Array.isArray(rows), 'saved map rows are missing');
      return rows;
    };
    const commitSave = async () => {
      await page.evaluate(() => document.querySelector('.mapmaker-alert')?.remove());
      await click('mapmaker:save');
      await page.waitForFunction(() => {
        const dialog = document.querySelector('dialog.native-mapmaker');
        return !!dialog && dialog.getAttribute('aria-busy') !== 'true' && !document.querySelector('[data-mapmaker-notice]') && !!document.querySelector('.mapmaker-alert');
      });
    };
    const geometry = async () => {
      const bounds = await page.locator('canvas.mapmaker-canvas').boundingBox();
      assert.ok(bounds && bounds.width > 0 && bounds.height > 0);
      assert.ok(bounds.width / bounds.height >= 21 / 33, 'source 33 by 21 view stays height-limited');
      const cell = bounds.height / (33 * 1.08);
      const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      return {
        cell,
        anchor: center,
        companion: { x: center.x + cell, y: center.y + cell },
        target: { x: center.x + 5 * cell, y: center.y + cell },
      };
    };
    const hit = async point => page.evaluate(value => document.elementFromPoint(value.x, value.y)?.tagName ?? '', point);
    const sameCanvas = async () => {
      assert.equal(await page.locator('canvas.mapmaker-canvas').getAttribute('data-same-canvas'), 'move');
      assert.equal(await page.locator('canvas.mapmaker-canvas').evaluate(node => node.isConnected), true);
    };
    const mouse = (type, point, buttons) => cdp.send('Input.dispatchMouseEvent', {
      type, x: point.x, y: point.y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, modifiers: 0,
      clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: 'mouse',
    });
    const pointerDown = async point => {
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
      else { await mouse('mouseMoved', point, 0); await mouse('mousePressed', point, 1); }
    };
    const pointerMove = async point => {
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
      else await mouse('mouseMoved', point, 1);
    };
    const pointerUp = async point => {
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await mouse('mouseReleased', point, 0);
    };
    const tap = async point => { await pointerDown(point); await pointerUp(point); };
    const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const gridPath = () => page.locator('.mapmaker-cell-grid path').getAttribute('d');
    const holdStill = async point => { await pointerDown(point); await page.waitForTimeout(400); await settled(); };

    await click('menu'); await click('mapmaker'); await page.waitForSelector('dialog.native-mapmaker[data-phase="list"]');
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Object move'); await click('mapmaker:confirm');
    await page.waitForSelector('canvas.mapmaker-canvas');
    await commitSave();
    const template = await readRows();
    assert.equal(template.length, 33, 'source default template is 33 rows high');
    assert.ok(template.every(row => row.length === 21), 'source default template is 21 cells wide');
    assert.equal(template[anchorCell.y][anchorCell.x], '.', 'center cell 10,16 is Open');
    assert.equal(template[companionCell.y][companionCell.x], '.', 'companion cell 11,17 is Open');
    assert.equal(template[targetCell.y][targetCell.x], '.', 'target cell 15,17 is Open');
    assert.equal(template[anchorCell.y][14], '.', 'grab-offset cell 14,16 is Open');
    await click('mapmaker:tile:K');
    await page.locator('canvas.mapmaker-canvas').evaluate(node => { node.dataset.sameCanvas = 'move'; });
    let place = await geometry();
    assert.equal(await hit(place.anchor), 'CANVAS');
    await tap(place.anchor); await commitSave();
    assert.deepEqual(await readRows(), withCell(template, anchorCell.x, anchorCell.y, 'K'), 'first tap paints SpringBoard K at the center anchor');
    await tap(place.anchor); await commitSave();
    const original = await readRows();
    const byte = original[anchorCell.y][anchorCell.x];
    assert.equal(byte, 'U', 'one new tap advances SpringBoard K exactly once');
    assert.deepEqual(original, withCell(template, anchorCell.x, anchorCell.y, byte), 'rotation changes only the anchor byte');
    assert.equal(original[anchorCell.y][anchorCell.x + 1], '.');
    assert.equal(original[companionCell.y][anchorCell.x], '.');
    assert.equal(original[companionCell.y][companionCell.x], '.');
    const persisted = await readArchive();
    await page.evaluate(() => {
      window.__moveInputEvents = [];
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(type, event => {
        window.__moveInputEvents.push({ type, x:event.clientX, y:event.clientY, button:event.button, buttons:event.buttons, pointerId:event.pointerId, target:event.target?.tagName, canvas:!!event.target?.matches?.('canvas.mapmaker-canvas'), time:performance.now() });
      }, true);
    });
    await sameCanvas();
    place = await geometry();
    assert.equal(await hit(place.companion), 'CANVAS');
    assert.equal(await hit(place.target), 'CANVAS');
    await holdStill(place.companion);
    const gridAtPickup = await gridPath();
    assert.equal(typeof gridAtPickup, 'string');
    assert.ok(gridAtPickup.includes('M'), 'cell grid is drawn before the ghost moves');
    assert.equal(await readArchive(), persisted, 'archive stays unchanged when the companion is picked up');
    await sameCanvas();
    for (let step = 1; step <= 4; step++) await pointerMove({ x: place.companion.x + step * place.cell, y: place.companion.y });
    await settled();
    assert.equal(await gridPath(), gridAtPickup, 'the ghost move does not pan the camera');
    assert.equal(await readArchive(), persisted, 'archive stays unchanged during the pointer-move ghost');
    await sameCanvas();
    await pointerUp(place.target);
    const dragInput = await page.evaluate(()=>window.__moveInputEvents);
    const upIndex = dragInput.findIndex(event=>event.type==='pointerup');
    const lostIndex = dragInput.findIndex(event=>event.type==='lostpointercapture');
    assert.ok(upIndex >= 0, 'drag emitted a pointerup');
    assert.ok(lostIndex < 0 || lostIndex > upIndex, 'capture stays held until pointerup during a continuous drag');
    assert.equal(await readArchive(), persisted, 'releasing the ghost does not write the archive');
    await commitSave();
    const moved = await readRows();
    const expected = withCell(withCell(original, anchorCell.x, anchorCell.y, '.'), targetCell.x, targetCell.y, byte);
    assert.equal(moved[anchorCell.y][anchorCell.x], '.', 'original anchor is Open');
    assert.equal(moved[targetCell.y][targetCell.x], byte, 'cursor cell 15,17 is the target anchor and keeps the same byte');
    assert.equal(moved[anchorCell.y][14], original[anchorCell.y][14], 'the drop is not the companion grab offset');
    assert.deepEqual(moved, expected, 'one horizontal move of four cells relocates only that object');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileBefore);
    await click('mapmaker:undo'); await commitSave();
    assert.deepEqual(await readRows(), original, 'one undo restores the full pre-move map');
    assert.equal(await readArchive(), persisted, 'undo save returns the original archive snapshot');

    place = await geometry();
    const cancelAt = { x: place.companion.x + place.cell, y: place.companion.y };
    if (touch) {
      await holdStill(place.companion);
      await pointerMove(cancelAt);
      assert.equal(await readArchive(), persisted, 'archive stays unchanged after pickup and before pointercancel');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } else {
      await page.locator('canvas.mapmaker-canvas').evaluate(node => node.addEventListener('pointerdown', event => { node.dataset.testPointerId = String(event.pointerId); }, { once: true }));
      await holdStill(place.companion);
      await pointerMove(cancelAt);
      assert.equal(await readArchive(), persisted, 'archive stays unchanged after pickup and before capture loss');
      const pointerId = await page.locator('canvas.mapmaker-canvas').getAttribute('data-test-pointer-id');
      assert.ok(pointerId, 'desktop pointer capture id is missing');
      await page.locator('canvas.mapmaker-canvas').evaluate((node, id) => node.releasePointerCapture(Number(id)), pointerId);
      await pointerUp(cancelAt);
    }
    await settled();
    assert.equal(await readArchive(), persisted, 'cancellation does not write an archive snapshot');
    await commitSave();
    assert.deepEqual(await readRows(), original, 'cancellation after pickup restores the persisted rows');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileBefore);

    place = await geometry();
    const resizeAt = { x: place.companion.x + place.cell, y: place.companion.y };
    await holdStill(place.companion);
    await pointerMove(resizeAt);
    assert.equal(await readArchive(), persisted, 'archive stays unchanged before resize cancellation');
    await sameCanvas();
    await page.setViewportSize({ width: width + 1, height });
    await page.waitForTimeout(350);
    assert.equal(await page.locator('canvas.mapmaker-canvas').evaluate(node => node.isConnected && node.dataset.sameCanvas === 'move'), true, 'resize keeps the same canvas');
    assert.equal(await readArchive(), persisted, 'resize restores the move before any archive snapshot');
    await pointerUp(resizeAt);
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const box = document.querySelector('canvas.mapmaker-canvas')?.getBoundingClientRect();
      return !!box && box.width > 0 && box.height > 0;
    });
    await commitSave();
    assert.deepEqual(await readRows(), original, 'resize cancellation leaves the persisted rows in place');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), profileBefore, 'profile storage is unchanged');
    await sameCanvas();
    const screenshot = `move-${width}.png`;
    await page.screenshot({ path: path.join(output, screenshot) });
    report.cases.push({
      width, height, touch, byte, anchorCell, companionCell, targetCell,
      template: { height: 33, width: 21 }, paintedK: true, rotated: true, originalAnchorOpen: true,
      targetSameByte: true, cursorIsTargetAnchor: true, oneUndo: true, archiveUnchangedDuringGesture: true,
      cancellation: touch ? 'pointercancel' : 'captureloss', resizeRestored: true, profileUnchanged: true,
      sameCanvas: true, dragInput, screenshot, status: 'passed',
    });
    assert.deepEqual(report.httpErrors, []);
    assert.deepEqual(report.failedRequests, []);
    assert.deepEqual(report.errors, []);
    await page.waitForLoadState('networkidle'); await context.close(); page = null;
  }
  assert.equal(report.cases.length, 2);
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if(page&&!page.isClosed()) report.pointerEvents = await page.evaluate(()=>window.__moveInputEvents??[]).catch(()=>[]);
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
}
