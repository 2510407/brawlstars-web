import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174', output = process.env.BRAWL_OUTPUT ?? 'test-results/ranked-track';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const report = { status: 'running', data: 'Frozen Android observations; no server synchronization', androidPixelParity: false, cases: [], bundleChecks: [], errors: [] };
let active;
try {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1920, height: 900 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
    const page = active = await context.newPage(); page.setDefaultTimeout(60000);
    page.on('pageerror', error => report.errors.push(error.message));
    await page.goto(url); await page.waitForSelector('.native-home');
    const bundle = await assertCompiledEntry(page), profile = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
    report.bundleChecks.push(bundle);
    const click = locator => viewport.width === 844 ? locator.tap() : locator.click();
    await page.route('**/assets/native/ranked_fidelity/**/ui.json', route => route.fulfill({ status: 503, body: 'temporary failure' }));
    await click(page.locator('.native-home [data-action="ranked"]')); await page.waitForSelector('.native-notice');
    await page.unroute('**/assets/native/ranked_fidelity/**/ui.json');
    await click(page.locator('.native-notice [data-action="ranked"]')); await page.waitForSelector('.native-ranked[data-ranked-league="silver"]');
    await page.waitForSelector('[data-ranked-pass-actor] canvas'); assert.equal(await page.locator('[data-ranked-actor-error]').count(), 0);
    const scroll = page.locator('.native-ranked-scroll');
    await scroll.focus(); await page.keyboard.press('ArrowLeft'); await page.waitForSelector('.native-ranked[data-ranked-league="bronze"]'); await page.waitForTimeout(350);
    for (const league of ['silver', 'gold', 'diamond', 'mythic', 'legendary', 'masters', 'pro']) {
      await page.keyboard.press('ArrowRight'); await page.waitForSelector(`.native-ranked[data-ranked-league="${league}"]`); await page.waitForTimeout(350);
      assert.ok(await page.locator('[data-ranked-card]:not(:empty)').count() <= 3);
      if (['silver', 'legendary', 'pro'].includes(league)) await page.screenshot({ path: `${output}/${viewport.width}-${league}.png` });
    }
    await page.setViewportSize({ width: viewport.width + 1, height: viewport.height + 1 }); await page.waitForSelector('.native-ranked[data-ranked-league="pro"]');
    await click(page.locator('[data-native-path="competitive_track_screen_hud_left/left_button"]')); await page.waitForSelector('.native-ranked[data-ranked-league="silver"]'); await page.waitForTimeout(650);
    await page.setViewportSize(viewport);
    await page.locator('[data-ranked-pass-actor] canvas').evaluate(element => { element.dataset.identity = 'kept'; });
    const box = await scroll.boundingBox();
    if (viewport.width === 844) {
      const input = await context.newCDPSession(page), y = box.y + box.height * 0.35;
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.88, y }] });
      for (let step = 1; step <= 15; step++) {
        await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * (0.88 - 0.53 * step / 15), y }] });
        await page.waitForTimeout(16);
      }
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await input.detach();
    } else {
      await page.mouse.move(box.x + box.width * 0.88, box.y + box.height * 0.35); await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.35, { steps: 15 }); await page.mouse.up();
    }
    await page.waitForSelector('.native-ranked[data-ranked-league="gold"]'); await page.waitForTimeout(400);
    assert.equal(await page.locator('[data-ranked-pass-actor] canvas').getAttribute('data-identity'), 'kept');
    await click(page.locator('.native-ranked [data-action="ranked-leaderboards"]')); await page.waitForSelector('.native-leaderboards');
    for (const [season, scope, first] of [['current', 'global', 'Nanoxx'], ['current', 'local', 'Nanoxx'], ['previous', 'local', 'HK | Natrix'], ['previous', 'global', 'HK | Natrix']]) {
      await click(page.locator(`[data-action="ranked-board:${season}"]`)); await click(page.locator(`[data-action="ranked-board:${scope}"]`));
      assert.ok((await page.locator('[data-ranked-board-scroll]').innerText()).includes(first));
      assert.equal(await page.locator('.native-leaderboards [data-action^="leaderboards:tab:"]').count(), 0);
    }
    await page.screenshot({ path: `${output}/${viewport.width}-ranked-leaderboards.png` });
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-ranked[data-ranked-league="gold"]');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'ranked-leaderboards');
    await page.keyboard.press('Escape'); await page.waitForSelector('.native-home');
    assert.equal(await page.locator('[data-ranked-pass-actor] canvas').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), profile);
    report.cases.push({ viewport, bundle, retry: true, eightLeagues: true, drag: true, currentRankJump: true, resize: true, actorPreserved: true, fourRankedSelections: true, returnFocus: true, profilePreserved: true });
    await context.close();
  }
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); await active?.screenshot({ path: `${output}/failure.png` }).catch(() => {}); process.exitCode = 1; }
finally { await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failure: report.failure })); }
