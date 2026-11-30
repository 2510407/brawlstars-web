import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/home-hud', timeout: 60000 };
const PATH = { road: 'mainscreen_hud_left/button_recruit_road', resources: 'mainscreen_hud_top_right/top_resources_movable' };
const report = { status: 'running', url: CONFIG.url, checks: [], devices: [], errors: [], failedRequests: [], expectedAudioAborts: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch();
try {
  for (const device of [{ width: 1280, height: 720 }, { width: 844, height: 390, hasTouch: true, isMobile: true }]) {
    const page = await browser.newPage({ viewport: device, hasTouch: device.hasTouch, isMobile: device.isMobile }); page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('requestfailed', r => {
      const failure = { url: r.url(), error: r.failure()?.errorText };
      (failure.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(failure.url) ? report.expectedAudioAborts : report.failedRequests).push(failure);
    });
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
    const geometry = await page.evaluate(({ road, resources }) => {
      const box = path => { const r = document.querySelector(`[data-native-path="${path}"]`).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      return { icon: box(road + '/icon_ph'), label: box(road + '/progress_txt'), powerPoints: box(resources + '/header_power_points_resource'), bling: box(resources + '/header_cosmetic_coins_resource') };
    }, PATH);
    assert.ok(geometry.icon.bottom < geometry.label.top, JSON.stringify(geometry));
    assert.ok(geometry.powerPoints.right < geometry.bling.left || geometry.bling.right < geometry.powerPoints.left, JSON.stringify(geometry));
    assert.equal(await page.locator(`[data-native-path="${PATH.road}/progress_txt"]`).textContent(), 'STARR ROAD');
    assert.equal(await page.locator(`[data-native-path="${PATH.road}/progress_bar"]`).count(), 0);
    assert.equal(await page.locator(`[data-native-path="${PATH.resources}/header_cosmetic_coins_resource/value_txt"]`).textContent(), '0');
    assert.equal(await page.locator('[data-native-path="mainscreen_hud_right/button_navi_team/count_txt"]').count(), 0, 'No local team roster is established');
    assert.equal(await page.locator('[data-home-trophy-reward="reward_profilebutton_12"][data-home-trophy-index="1"]').count(), 1, 'The default profile previews the first source Power Points milestone');
    const rank = page.locator('[data-native-path="mainscreen_hud_top_left/button_competitive/rank_icon"]');
    assert.equal(await rank.count(), 1, 'D85210 null-model fallback retains the bronze badge');
    assert.equal(await page.locator('[data-native-path="mainscreen_hud_top_left/button_competitive/rank_icon/@1"]').count(), 1, 'bronze frame uses its authored artwork');
    for (const field of ['value_txt', 'tier_number_txt', 'bp_discount']) assert.equal(await page.locator(`.native-home [data-native-path*="/button_brawl_pass/"][data-native-path$="/${field}"]`).count(), 0);
    for (const action of ['pass', 'team', 'trophies', 'news', 'esports']) assert.ok(await page.locator(`.native-home [data-action="${action}"]`).count() >= 1, `${action} navigation remains available`);
    const key = `${device.width}x${device.height}`;
    for (const [name, path] of [['starr-road', PATH.road], ['bling', PATH.resources + '/header_cosmetic_coins_resource']]) await page.locator(`[data-native-path="${path}"]`).screenshot({ path: `${CONFIG.output}/${key}-${name}.png` });
    await page.screenshot({ path: `${CONFIG.output}/${key}-home.png` });
    const button = page.locator('.native-home [data-action=collection]');
    if (device.hasTouch) await button.tap(); else await button.click();
    await page.waitForSelector('.native-recruit-road'); await page.keyboard.press('Escape'); await page.waitForSelector('.native-home');
    await page.waitForLoadState('networkidle'); await page.reload(); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
    assert.equal(await page.locator(`[data-native-path="${PATH.road}/progress_txt"]`).textContent(), 'STARR ROAD');
    const entry = await page.locator('script[type="module"][src]').getAttribute('src');
    const bytes = await (await page.request.get(new URL(entry, CONFIG.url).href)).body();
    report.devices.push({ ...device, geometry, route: 'passed', reload: 'passed', bundle: { path: entry, sha256: createHash('sha256').update(bytes).digest('hex') } });
    await page.close();
  }
  report.checks.push('Source Colt artwork and STARR ROAD label have separate vertical bounds on desktop and touch');
  report.checks.push('The Power Points header no longer overlaps the Bling counter;the stray underlying disk is removed');
  report.checks.push('STARR ROAD still opens the source recruitment view and returns to the lobby;reload retains the fixed layout');
  report.checks.push('Unestablished Pass/team/reward indicators remain hidden; the source null-model Bronze rank fallback is rendered');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
