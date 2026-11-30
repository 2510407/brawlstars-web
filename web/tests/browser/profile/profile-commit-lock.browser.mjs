import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/profile-commit-lock', timeout: 60000, profile: 'brawlstars.dev.profile.v1', lockDatabase: 'brawlstars.dev.profile-commit-lock.v1' };
const report = { status: 'running', checks: [], errors: [], scope: 'Two-tab stale-profile rejection through the real IndexedDB readwrite fallback; no server account state.' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const attachErrors = page => page.on('pageerror', error => errors.push(error.message));
const hideLocksAndRecordIndexedDB = page => page.addInitScript(() => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  const calls = window.__profileCommitLockCalls = [];
  const originalOpen = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function(name, version) { calls.push({ type: 'open', name, version }); return originalOpen.call(this, name, version); };
  const originalTransaction = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function(storeNames, mode, options) { calls.push({ type: 'transaction', name: this.name, storeNames: Array.from(typeof storeNames === 'string' ? [storeNames] : storeNames), mode }); return originalTransaction.call(this, storeNames, mode, options); };
});
let context;
try {
  context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const first = await context.newPage(); attachErrors(first); first.setDefaultTimeout(CONFIG.timeout); await hideLocksAndRecordIndexedDB(first);
  await first.goto(CONFIG.url); await first.waitForSelector('.native-home');
  await first.evaluate(key => { const value = JSON.parse(localStorage.getItem(key)); value.trophies.shelly = 15; value.statistics.highestTrophies = 15; localStorage.setItem(key, JSON.stringify(value)); }, CONFIG.profile);
  await first.reload(); await first.waitForSelector('.native-home');
  await first.locator('[data-action=trophies]').click(); await first.waitForSelector('[data-milestone="1"]');
  for (const index of [1, 2]) {
    await first.locator(`[data-milestone="${index}"]`).click(); await first.waitForSelector('.native-reward');
    await first.locator('[data-action=reward-continue]').click(); await first.waitForSelector('.native-reward', { state: 'detached' });
  }

  const second = await context.newPage(); attachErrors(second); second.setDefaultTimeout(CONFIG.timeout); hideLocksAndRecordIndexedDB(second);
  await second.goto(CONFIG.url); await second.waitForSelector('.native-home');
  await second.locator('[data-action=trophies]').click();
  await second.waitForSelector('[data-milestone="3"]');
  await Promise.all([first.locator('[data-milestone="3"]').click(), second.locator('[data-milestone="3"]').click()]);
  const outcomes = await Promise.all([first, second].map(async page => {
    await page.waitForFunction(() => document.querySelector('.native-reward') || document.querySelector('.native-trophy-notice'));
    return { page, reward: await page.locator('.native-reward').count(), notice: await page.locator('.native-trophy-notice').count() };
  }));
  const winner = outcomes.find(outcome => outcome.reward === 1), stale = outcomes.find(outcome => outcome.notice === 1);
  assert.equal(outcomes.filter(outcome => outcome.reward === 1).length, 1);
  assert.equal(outcomes.filter(outcome => outcome.notice === 1).length, 1);
  assert.ok(winner, 'one tab should show the committed reward');
  assert.ok(stale, 'the other tab should show a stale-profile notice');
  assert.match(await stale.page.locator('.native-trophy-notice').innerText(), /another tab|changed|reload/i);
  const lockCalls = await Promise.all([first, second].map(page => page.evaluate(() => window.__profileCommitLockCalls)));
  const allCalls = lockCalls.flat();
  assert.ok(allCalls.some(call => call.type === 'open' && call.name === CONFIG.lockDatabase), 'the real lock database should be opened');
  assert.ok(allCalls.some(call => call.type === 'transaction' && call.name === CONFIG.lockDatabase && call.mode === 'readwrite' && call.storeNames.includes('commit')), 'the real readwrite commit transaction should be used');
  await winner.page.locator('[data-action=reward-continue]').click(); await winner.page.waitForSelector('.native-reward', { state: 'detached' });
  const progression = await winner.page.evaluate(key => JSON.parse(localStorage.getItem(key)).progression, CONFIG.profile);
  assert.deepEqual(progression.claimed, [1, 2, 3]);
  assert.equal(progression.balances.Credits, 0);
  assert.equal(progression.localRecruitment.fame, 160);
  assert.deepEqual(progression.localRecruitment.conversions, [{ index: 3, credits: 160, fame: 160, fameAfter: 160 }]);
  await stale.page.keyboard.press('Escape'); await stale.page.reload(); await stale.page.waitForSelector('.native-home');
  await stale.page.locator('[data-action=trophies]').click(); await stale.page.waitForSelector('.native-trophies');
  assert.equal(await stale.page.locator('.native-reward').count(), 0, 'reopening the trophy road must not show a second TM_3 reward');
  const resumed = await stale.page.evaluate(key => JSON.parse(localStorage.getItem(key)).progression, CONFIG.profile);
  assert.equal(resumed.localRecruitment.conversions.length, 1);
  assert.equal(resumed.localRecruitment.fame, 160);
  report.checks.push('Two real tabs serialized TM_3 through IndexedDB readwrite: one native reward, one stale notice; balances contain zero Credits, 160 Fame and one conversion.');
  report.checks.push('After dismissing the stale notice and reloading, reopening the trophy road does not present or grant TM_3 again.');

  const failedContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const failed = await failedContext.newPage(); attachErrors(failed); failed.setDefaultTimeout(CONFIG.timeout);
  await failed.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    IDBFactory.prototype.open = function() { throw new DOMException('injected IndexedDB open failure', 'UnknownError'); };
  });
  await failed.goto(CONFIG.url); await failed.waitForSelector('.native-home');
  await failed.evaluate(key => { const value = JSON.parse(localStorage.getItem(key)); value.trophies.shelly = 15; value.statistics.highestTrophies = 15; localStorage.setItem(key, JSON.stringify(value)); }, CONFIG.profile);
  await failed.reload(); await failed.waitForSelector('.native-home');
  await failed.locator('[data-action=trophies]').click(); await failed.waitForSelector('[data-milestone="1"]');
  const before = await failed.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  await failed.locator('[data-milestone="1"]').click(); await failed.waitForSelector('.native-trophy-notice');
  assert.match(await failed.locator('.native-trophy-notice').innerText(), /lock|storage|save|IndexedDB/i);
  assert.equal(await failed.evaluate(key => localStorage.getItem(key), CONFIG.profile), before);
  report.checks.push('An IndexedDB open failure shows a refusal and leaves localStorage unchanged.');
  await failedContext.close();

  assert.deepEqual(errors, []); report.errors = errors; report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); report.errors = errors; process.exitCode = 1;
} finally {
  if (context) await context.close();
  await browser.close();
  await writeFile(CONFIG.output + '/verification.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
