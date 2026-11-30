import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-modifiers-shell';
const profileKey = 'brawlstars.dev.profile.v1', archiveKey = 'brawlstars.dev.mapmaker.v1';
const report = { status: 'running', url, fixture: 'Synthetic local profile, source template, real browser pointer/touch events.', cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], httpErrors: [], bundle: null, android: 'unrun', limits: ['Source popup/title/close only. Row filtering, active settings and modifier gameplay remain unimplemented; this verifies the existing local availability notice in its source shell.'] };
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
    await click('mapmaker:new'); await page.locator('#mapmaker-name').fill('Modifier view'); await click('mapmaker:confirm');
    const canvas = page.locator('canvas.mapmaker-canvas'); await canvas.waitFor();
    await click('mapmaker:save');
    const baseline = await page.evaluate(key=>localStorage.getItem(key),archiveKey);
    await canvas.evaluate(node=>node.dataset.testModifierCanvas='retained');
    await click('mapmaker:modifiers');
    const notice=page.locator('[data-mapmaker-notice]'); await notice.waitFor({state:'visible'});
    assert.equal(await notice.getAttribute('aria-label'),'Modifiers');
    const close=notice.locator('[data-native-path="popup_editor_modifier/button_close"]');
    assert.equal(await close.count(),1,'the captured source close path is rendered');
    assert.equal(await notice.locator('[data-native-path^="popup_generic/"]').count(),0,'Modifiers uses its own source scene');
    assert.ok((await notice.textContent()).includes('Modifiers are unavailable.'));
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-native-path')),'popup_editor_modifier/button_close');
    for(let i=0;i<3;i++) {await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-native-path')),'popup_editor_modifier/button_close');}
    await page.screenshot({path:path.join(output,`modifiers-${width}.png`)});
    await page.keyboard.press('Escape'); await notice.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-action')),'mapmaker:modifiers','Escape restores the opening control');
    await page.keyboard.press('Enter'); await notice.waitFor({state:'visible'});
    await page.setViewportSize({width:width+1,height});
    await page.waitForFunction(()=>document.activeElement?.getAttribute('data-native-path')==='popup_editor_modifier/button_close');
    await page.setViewportSize({width,height});
    if(touch) await close.tap(); else await close.click();
    await notice.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-action')),'mapmaker:modifiers','source close restores focus');
    assert.equal(await canvas.getAttribute('data-test-modifier-canvas'),'retained');
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),archiveKey),baseline);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),profileKey),before);
    report.cases.push({width,height,touch,sourcePopup:true,sourceTitle:true,sourceClose:true,focusTrapped:true,escapeAndCloseRestoreFocus:true,resizeKeepsModal:true,archiveUnchanged:true,profileUnchanged:true,screenshot:`modifiers-${width}.png`,status:'passed'});
    await page.waitForLoadState('networkidle'); await context.close(); page=null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.httpErrors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2)+'\n'); console.log(JSON.stringify(report, null, 2));
}
