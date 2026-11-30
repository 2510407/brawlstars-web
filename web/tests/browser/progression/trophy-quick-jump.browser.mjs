import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? '../research/native/browser-runs/trophy-quick-jump', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
const report = { status: 'running', url: CONFIG.url, checks: [], devices: [], errors: [], failedRequests: [], unexpectedHttp: [], expectedAudioAborts: [], nativeAndroidComparison: 'unrun', browserClockAndBounds: 'adapter' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch();
const action = (page, side) => page.locator(`[data-action="trophy-quick:${side}"]`);
const geometry = page => page.locator('.native-trophy-scroll').evaluate(area => {
  const scale = Number(area.closest('dialog').style.getPropertyValue('--ui-scale'));
  return { left: area.scrollLeft / scale, scale, width: Math.ceil(Math.fround(innerWidth / scale)), max: (area.scrollWidth - area.clientWidth) / scale };
});
const scroll = (page, left) => page.locator('.native-trophy-scroll').evaluate((area, value) => { area.scrollLeft = value * Number(area.closest('dialog').style.getPropertyValue('--ui-scale')); }, left);
const profile = page => page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
const activate = (page, side, touch) => touch ? action(page, side).tap() : action(page, side).click();
let page;
try {
  for (const device of [{ width: 1280, height: 720 }, { width: 844, height: 390, touch: true }]) {
    const context = await browser.newContext({ viewport: device, hasTouch: !!device.touch, isMobile: !!device.touch });
    await context.addInitScript(key=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({version:1,statistics:{highestTrophies:0,wins3v3:0,winsShowdown:0}}));},CONFIG.profile);
    page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) report.unexpectedHttp.push(`${response.status()} ${response.url()}`); });
    page.on('requestfailed', request => {
      const failure = `${request.failure()?.errorText} ${request.url()}`;
      (request.failure()?.errorText === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(request.url()) ? report.expectedAudioAborts : report.failedRequests).push(failure);
    });
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
    const originalProfile = await profile(page);
    await page.locator('[data-action="trophies"]').click(); await action(page, 'right').waitFor();
    await page.waitForSelector('.native-trophy-part svg');
    const start = await geometry(page), target = Number(await action(page, 'right').getAttribute('data-target-position'));
    assert.ok(target > start.left + start.width);
    const rightBox = await action(page, 'right').boundingBox();
    assert.ok(rightBox && rightBox.x < device.width && rightBox.x + rightBox.width > 0);
    await activate(page, 'right', device.touch);
    await page.waitForFunction(() => document.querySelector('.native-trophies')?.dataset.quickAnimating);
    await page.waitForFunction(() => !document.querySelector('.native-trophies')?.dataset.quickAnimating);
    const end = await geometry(page);
    assert.ok(Math.abs(end.left - Math.min(end.max, Math.max(0, Math.max(540, target) - end.width / 2))) < 2 / end.scale);
    assert.equal(await profile(page), originalProfile);
    report.checks.push(`${device.width}: source right button reaches its selected position without changing the profile`);

    await scroll(page, 20000); await action(page, 'left').waitFor();
    const leftTarget = Number(await action(page, 'left').getAttribute('data-target-position'));
    await activate(page, 'left', device.touch);
    await page.waitForFunction(() => !document.querySelector('.native-trophies')?.dataset.quickAnimating);
    const back = await geometry(page);
    assert.ok(Math.abs(back.left - Math.max(0, Math.max(540, leftTarget) - back.width / 2)) < 2 / back.scale);
    report.checks.push(`${device.width}: accelerated backward jump and 540 source floor`);

    await scroll(page, 20000); await action(page, 'left').waitFor(); await activate(page, 'left', device.touch);
    await page.waitForFunction(() => document.querySelector('.native-trophies')?.dataset.quickAnimating);
    await page.locator('.native-trophy-scroll').dispatchEvent('wheel', { deltaY: 150, deltaX: 0 });
    assert.equal(await page.locator('.native-trophies').getAttribute('data-quick-animating'), null);
    const stopped = await geometry(page); await page.waitForTimeout(160); const stoppedAgain = await geometry(page);
    assert.ok(Math.abs(stopped.left - stoppedAgain.left) < 2 / stopped.scale);

    await scroll(page, 20000); await action(page, 'left').waitFor(); await activate(page, 'left', device.touch);
    await page.setViewportSize({ width: device.width + 57, height: device.height + 31 });
    await page.waitForFunction(() => !document.querySelector('.native-trophies')?.dataset.quickAnimating);
    assert.ok(await page.locator('.native-trophy-shortcuts svg').count());
    await page.screenshot({ path: `${CONFIG.output}/${device.width}-controls.png` });
    await scroll(page, 20000); await action(page, 'left').waitFor(); await activate(page, 'left', device.touch);
    await page.evaluate(() => { window.retiredTrophyArea = document.querySelector('.native-trophy-scroll'); });
    await page.locator('[data-action="trophy-map"]').click(); await page.waitForSelector('.native-trophy-map-art');
    const retired = await page.evaluate(() => window.retiredTrophyArea.scrollLeft); await page.waitForTimeout(160);
    assert.equal(await page.evaluate(() => window.retiredTrophyArea.scrollLeft), retired);
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-trophy-scroll');
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-trophies', { state: 'detached' });
    assert.equal(await profile(page), originalProfile);
    report.checks.push(`${device.width}: wheel, resize, map and close cancel motion; source navigation and profile preserved`);

    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.locator('[data-action="trophies"]').click();
    await action(page, 'right').waitFor(); const reducedTarget = Number(await action(page, 'right').getAttribute('data-target-position'));
    await activate(page, 'right', device.touch);
    assert.equal(await page.locator('.native-trophies').getAttribute('data-quick-animating'), null);
    const reduced = await geometry(page); assert.ok(Math.abs(reduced.left - Math.max(0, Math.max(540, reducedTarget) - reduced.width / 2)) < 2 / reduced.scale);
    await page.keyboard.press('Escape');

    await page.evaluate(key => { const saved = JSON.parse(localStorage.getItem(key)); saved.statistics.highestTrophies = null; localStorage.setItem(key, JSON.stringify(saved)); }, CONFIG.profile);
    await page.reload(); await page.waitForSelector('.native-home'); await page.locator('[data-action="trophies"]').click();
    await page.waitForSelector('.native-trophy-shortcuts[data-shortcut-state="unavailable"]');
    assert.equal(await page.locator('[data-action^="trophy-quick:"]').count(), 0);
    await page.waitForSelector('.native-trophy-part svg');
    report.checks.push(`${device.width}: reduced motion final pose and unknown peak discard shortcut snapshot`);
    await page.waitForLoadState('networkidle'); report.devices.push({ ...device, rightTarget: target, leftTarget, finalLeft: end.left });
    await context.close(); page = undefined;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.unexpectedHttp, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error); if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report));
}
