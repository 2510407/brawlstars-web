import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-move-interrupt';
const profileKey = 'brawlstars.dev.profile.v1', archiveKey = 'brawlstars.dev.mapmaker.v1';
const tile = process.env.BRAWL_TILE ?? 'K', placedByte = tile === 'K' ? 'U' : tile;
const grabOffset = tile === 'K' ? 1 : 0;
const report = { status: 'running', url, fixture: 'Synthetic local profile, source template, real browser pointer/touch events.', cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], bundle: null, android: 'unrun', limits: ['Browser cancellation and preview policy only; no Android input or native camera claim.'] };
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
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Move interrupt'); await click('mapmaker:confirm');
    const canvas = page.locator('canvas.mapmaker-canvas'); await canvas.waitFor();
    await click('mapmaker:save');
    const bounds = await canvas.boundingBox(); assert.ok(bounds);
    const px = bounds.x+bounds.width/2, py = bounds.y+bounds.height/2;
    const cell = bounds.height/(33*1.08), cx = 10, cy = 16;
    const cdp = touch ? await context.newCDPSession(page) : null;
    const stored = () => page.evaluate(key => localStorage.getItem(key), archiveKey);
    const paint = async (x,y) => touch ? page.touchscreen.tap(x,y) : page.mouse.click(x,y);
    await click(`mapmaker:tile:${tile}`); await paint(px,py); if(tile==='K') await paint(px,py); await click('mapmaker:save');
    const baseline = await stored(); assert.equal(JSON.parse(baseline).records.at(-1).rows[cy][cx], placedByte);
    const start = async () => {
      if(touch) await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:px+grabOffset*cell,y:py+grabOffset*cell,id:0}]});
      else { await page.mouse.move(px+grabOffset*cell,py+grabOffset*cell); await page.mouse.down(); }
      await page.waitForTimeout(300);
    };
    const finish = async () => touch ? cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}) : page.mouse.up();
    await start();
    await page.screenshot({path:path.join(output,`held-origin-${width}.png`)});
    if(touch) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:px+4*cell,y:py+cell,id:0}]});
    else await page.mouse.move(px+4*cell,py+cell);
    await page.screenshot({path:path.join(output,`moving-${width}.png`)});
    assert.equal(await stored(),baseline,'preview does not write archive');
    await page.keyboard.press('Escape'); await finish();
    assert.equal(await page.locator('[data-mapmaker-notice]').count(),0,'Escape cancels the move before leave confirmation');
    await page.waitForSelector('dialog.native-mapmaker[data-phase="edit"]');
    await click('mapmaker:save'); assert.equal(await stored(),baseline,'Escape restores the entire original object');
    await start(); await page.setViewportSize({width:width+1,height}); await page.waitForTimeout(100); await finish();
    await page.setViewportSize({width,height}); await click('mapmaker:save');
    assert.equal(await stored(),baseline,'resize restores the pickup snapshot');
    await start();
    const save=page.locator('[data-action="mapmaker:save"]').last(); await save.focus(); await page.keyboard.press('Enter'); await finish();
    await page.waitForFunction(()=>!document.querySelector('dialog.native-mapmaker')?.hasAttribute('aria-busy'));
    assert.equal(await stored(),baseline,'keyboard SAVE cancels the move before reading rows');
    await start();
    if(touch) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:px+4*cell,y:py+cell,id:0}]});
    else await page.mouse.move(px+4*cell,py+cell);
    await finish(); await click('mapmaker:save');
    const moved = await stored(), expected = JSON.parse(baseline).records.at(-1).rows.map(row=>[...row]);
    expected[cy][cx]='.'; expected[cy+1][cx+4]=placedByte;
    assert.deepEqual(JSON.parse(moved).records.at(-1).rows,expected.map(row=>row.join('')),'drop uses current cursor anchor and keeps the original orientation');
    await click('mapmaker:undo'); await click('mapmaker:save'); assert.equal(await stored(),baseline,'one undo restores the full move');
    await click('mapmaker:redo'); await click('mapmaker:save'); assert.equal(await stored(),moved,'one redo reapplies the same orientation and target');
    await page.screenshot({path:path.join(output,`dropped-${width}.png`)});
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),profileKey),before);
    report.cases.push({width,height,touch,tile,placedByte,targetClient:{x:px+4*cell,y:py+cell},cellSize:cell,initialGhostScreenshot:`held-origin-${width}.png`,movingScreenshot:`moving-${width}.png`,droppedScreenshot:`dropped-${width}.png`,escapeRestores:true,resizeRestores:true,saveCancelsBeforeRead:true,dropPreservesOrientation:true,oneUndo:true,oneRedo:true,profileUnchanged:true,status:'passed'});
    await page.waitForLoadState('networkidle'); await context.close(); page=null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2)+'\n'); console.log(JSON.stringify(report, null, 2));
}
