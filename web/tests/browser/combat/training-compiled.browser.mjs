import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5177';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/training-compiled';
const triedBrawler = process.env.BRAWL_TRAINING_BRAWLER ?? 'shelly';
assert.match(triedBrawler, /^[a-z0-9_-]+$/);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const report = { status: 'running', base, triedBrawler, runnerSha256: sha(await readFile(new URL(import.meta.url))),
  errors: [], failedResponses: [], checks: [],
  limits: ['Compiled UI journey without internal diagnostics; native pixel parity and DPS reset semantics remain unverified.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.BRAWL_ANGLE ? { args: [`--use-angle=${process.env.BRAWL_ANGLE}`] } : {}) });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(90000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(response.url()); });
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
    version: 1, selected: 'colt', sound: false, music: false,
  })));
  await page.goto(base);
  await page.waitForSelector('.native-home');
  report.entry = await page.locator('script[type=module][src]:not([src="/@vite/client"])').first().getAttribute('src');
  assert.match(report.entry, /^\/assets\/index-[\w-]+\.js$/);
  report.entrySha256 = sha(await (await page.request.get(new URL(report.entry, base).href)).body());
  if (process.env.BRAWL_EXPECTED_SHA) assert.equal(report.entrySha256, process.env.BRAWL_EXPECTED_SHA);
  const profile = () => page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1'));
    return { selected: p.selected, trophies: p.trophies, progression: p.progression };
  });
  const baseline = await profile();
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill(triedBrawler);
  await page.locator(`.native-brawler-card[data-value="${triedBrawler}"]`).click();
  const detail = page.locator('.native-brawler-detail');
  await detail.waitFor();
  await page.locator('[data-action=toggle-try-popover]').click();
  await page.setViewportSize({ width: 1024, height: 576 });
  await page.locator('[data-action=training-brawler]').click();
  await page.waitForFunction(()=>document.querySelector('.match-screen') || document.querySelector('dialog[open]')?.textContent?.includes('COULD NOT LOAD'));
  assert.equal(await page.locator('.match-screen').count(),1,await page.locator('body').innerText());
  const hud = page.locator('.native-match-hud');
  assert.match(await hud.innerText(), /Damage per second:/i);
  assert.equal(await hud.locator('.native-match-scores, .native-match-timer').count(), 0);
  const targets = page.locator('[data-training-target-id]:visible');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-training-target-id]')]
    .filter(node => !node.hidden && !node.dataset.failure).length === 4);
  assert.equal(await targets.count(), 4);
  assert.equal(await page.locator('[data-action="training-footer:edit-controls"]').count(), 0);
  assert.equal(await page.locator('.desktop-hints,.controls-list,.touch-help').count(), 0);
  await page.waitForFunction(() => document.querySelector('.native-match-hud .native-hud-layer')?.getAttribute('data-paused') === 'false');
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-training-target-id]')]
    .some(node => /: (?!4000\/4000)\d+\/4000/.test(node.getAttribute('aria-label') ?? '')));
  report.targetLabelsAfterShot = await targets.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
  await page.screenshot({ path: output + '/training-damage.png' });
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open] [data-action=resume]');
  assert.match(await hud.innerText(), /Damage per second:/i);
  await page.locator('dialog[open] [data-action=resume]').click();
  await page.locator('[data-action="training-footer:exit"]').click();
  await detail.waitFor();
  assert.equal(await detail.getAttribute('data-brawler'), triedBrawler);
  assert.deepEqual(await profile(), baseline);
  report.checks.push('Training opens from the inspected hero, survives resize and pause, renders four target health bars, accepts a real shot, and returns without profile progression.');
  await page.locator('[data-action=toggle-try-popover]').click();
  await page.locator('[data-action=practice-brawler]').click();
  await page.waitForSelector('.match-screen');
  assert.equal(await page.locator('.desktop-hints,.controls-list,.touch-help').count(), 0);
  assert.doesNotMatch(await page.locator('.native-match-hud').innerText(), /Damage per second:/i);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open] [data-action=exit]').click();
  await detail.waitFor();
  assert.equal(await detail.getAttribute('data-brawler'), triedBrawler);
  assert.deepEqual(await profile(), baseline);
  report.checks.push('Practice uses its separate combat HUD and returns to the inspected hero without ranked progression. Its arena policy remains local.');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error);
  if (page && !page.isClosed()) {
    report.failureText = await page.locator('body').innerText().catch(() => '');
    await page.screenshot({ path: output + '/failure.png', timeout: 10000 }).catch(() => {});
  }
  throw error;
} finally {
  await browser.close();
  await writeFile(output + '/verification.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
