import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/recruit-credits', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
const report = { status: 'running', checks: [], errors: [], consoleErrors: [], nativeAndroidComparison: 'unrun', scope: 'Actual local trophy grant and Fame view. Synthetic15-trophy eligibility input;no native account or mixed-ownership queue.' };
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch(); let page;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.evaluate(key => { const value = JSON.parse(localStorage.getItem(key)); value.trophies.shelly = 15; value.statistics.highestTrophies = 15; localStorage.setItem(key, JSON.stringify(value)); }, CONFIG.profile);
  await page.reload(); await page.waitForSelector('.native-home');
  const saved = () => page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  const state = async () => JSON.parse(await saved()).progression;
  const enterRoad = async () => { await page.locator('.native-home [data-action=collection]').click(); await page.waitForSelector('.native-recruit-road'); };
  await page.locator('[data-action=trophies]').click(); await page.waitForSelector('[data-milestone="1"]');
  for (const index of [1, 2]) {
    await page.locator(`[data-milestone="${index}"]`).click(); await page.waitForSelector('.native-reward'); await page.locator('[data-action=reward-continue]').click(); await page.waitForSelector('.native-reward', { state: 'detached' });
  }
  const before = await saved();
  await page.evaluate(key => { const set = Storage.prototype.setItem; window.__rejectFameWrite = true; Storage.prototype.setItem = function(k, text) { if (k === key && window.__rejectFameWrite && JSON.parse(text).progression?.localRecruitment) throw new DOMException('injected conversion quota', 'QuotaExceededError'); return set.call(this, k, text); }; }, CONFIG.profile);
  await page.locator('[data-milestone="3"]').click(); await page.waitForSelector('.native-trophy-notice'); assert.match(await page.locator('.native-trophy-notice').textContent(), /Could not save/); assert.equal(await saved(), before);
  await page.evaluate(() => { window.__rejectFameWrite = false; }); await page.keyboard.press('Escape');
  await page.locator('[data-milestone="3"]').click(); await page.waitForSelector('.native-reward');
  await page.waitForSelector('[data-native-path="gatcha_screen_recruit_token_drop/icon_animation/txt"]');
  assert.equal(await page.locator('[data-native-path="gatcha_screen_recruit_token_drop/icon_animation/txt"]').textContent(), 'x 160');
  const granted = await state(); assert.equal(granted.balances.Credits, 0); assert.equal(granted.localRecruitment.fame, 160);
  assert.deepEqual(granted.localRecruitment.conversions, [{ index: 3, credits: 160, fame: 160, fameAfter: 160 }]);
  await page.waitForTimeout(700); await page.screenshot({ path: CONFIG.output + '/credit-revelation.png', timeout: 15000 });
  report.checks.push('Actual TM_3 quota failure writes neither grant nor conversion;retry commits one original160-Credit presentation and160 Fame with zero remaining Credits');
  await page.keyboard.press('Escape'); await page.reload(); await page.waitForSelector('.native-home');
  const pending = await saved(); await enterRoad();
  assert.equal(await page.locator('[data-native-path="fame_panel/fame_tier_title"]').textContent(), 'GLOBAL FAME I');
  assert.equal(await page.locator('[data-native-path="fame_panel/progress_bar/value_txt"]').textContent(), '160/2000');
  assert.equal(await page.locator('[data-native-path="fame_panel/TID_FAME_PANEL_UNLOCK_INFO"]').count(), 0);
  await page.screenshot({ path: CONFIG.output + '/fame160.png', timeout: 15000 }); assert.equal(await saved(), pending);
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-home'); await page.locator('[data-action=trophies]').click(); await page.waitForSelector('.native-reward');
  assert.equal((await state()).localRecruitment.fame, 160); await page.locator('[data-action=reward-continue]').click(); await page.waitForSelector('.native-reward', { state: 'detached' });
  await page.reload(); await page.waitForSelector('.native-home'); await page.locator('[data-action=trophies]').click(); await page.waitForSelector('.native-trophies'); assert.equal(await page.locator('.native-reward').count(), 0);
  const completed = await state(); assert.equal(completed.localRecruitment.fame, 160); assert.equal(completed.balances.Credits, 0); assert.equal(completed.localRecruitment.conversions.length, 1);
  report.checks.push('Escape/reload preserves the committed Fame and original pending Credit presentation;Fame source title/bar reflect160/2000 before acknowledgement and acknowledgement never grants again');
  const completeProfile = await saved();
  const touch = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }); touch.setDefaultTimeout(CONFIG.timeout); touch.on('pageerror', e => report.errors.push(e.message));
  await touch.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: CONFIG.profile, value: completeProfile }); await touch.goto(CONFIG.url); await touch.waitForSelector('.native-home');
  const touchBefore = await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile); await touch.locator('[data-action=collection]').tap(); await touch.waitForSelector('.native-recruit-road');
  assert.equal(await touch.locator('[data-native-path="fame_panel/progress_bar/value_txt"]').textContent(), '160/2000');
  await touch.screenshot({ path: CONFIG.output + '/touch-fame160.png', timeout: 15000 }); await touch.locator('.native-recruit-road [data-action=close]').tap(); await touch.waitForSelector('.native-home');
  assert.equal(await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile), touchBefore);
  report.checks.push('The completed profile shows the earned source Fame state on the ordinary touch route without a profile write');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; if (page) await page.screenshot({ path: CONFIG.output + '/failure.png', timeout: 15000 }).catch(() => {}); }
finally { await writeFile(CONFIG.output + '/verification.json', JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
