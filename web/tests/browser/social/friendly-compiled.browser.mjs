import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import path from 'node:path';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5174', output: process.env.BRAWL_OUTPUT ?? 'test-results/friendly-compiled', timeout: 60000, profileKey: 'brawlstars.dev.profile.v1' };
const game = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const maps = Object.fromEntries(['GemGrab', 'Showdown', 'BrawlBall'].map(mode => [mode, game.maps.find(map => map.GameModeVariation === mode).Name]));
const report = { status: 'running', url: CONFIG.url, checks: [], bundleChecks: [], errors: [], failedRequests: [], expectedAudioAborts: [], unexpectedHttp: [], screenshots: [], androidComparison: 'unrun', devProbeUsed: false };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  for (const touch of [false, true]) {
    const context = await browser.newContext({ viewport: touch ? { width: 844, height: 390 } : { width: 1280, height: 720 }, ...(touch ? { isMobile: true, hasTouch: true } : {}) });
    await context.addInitScript(({ key, arena }) => localStorage.setItem(key, JSON.stringify({ version: 1, selected: 'shelly', mode: 'GemGrab', arena, trophies: { shelly: 10 }, wins: 0 })), { key: CONFIG.profileKey, arena: maps.GemGrab });
    page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => {
      const item = { url: request.url(), error: request.failure()?.errorText };
      (item.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg/.test(item.url) ? report.expectedAudioAborts : report.failedRequests).push(item);
    });
    page.on('response', response => { if (response.status() >= 400) report.unexpectedHttp.push({ url: response.url(), status: response.status() }); });
    const click = async selector => { const node = page.locator(selector); if (touch) await node.tap(); else await node.click(); };
    const profile = () => page.evaluate(key => localStorage.getItem(key), CONFIG.profileKey);
    await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
    report.bundleChecks.push({ ...await assertCompiledEntry(page), caseLabel: touch ? 'friendly-touch' : 'friendly-desktop' });
    const before = await profile();
    await click('[data-action="menu"]'); await click('[data-action="friendly"]');
    await page.waitForSelector('.native-friendly');
    const slots = async prefix => page.locator('.native-friendly [data-native-path]').evaluateAll((nodes, prefix) => nodes.filter(node => new RegExp(`^gameroom_party_mode/${prefix}_member_\\d+$`).test(node.dataset.nativePath)).length, prefix);
    assert.equal(await slots('ftvst'), 6);
    for (const mode of ['Showdown', 'BrawlBall']) {
      await click('.native-friendly [data-action="friendly-maps"]');
      assert.equal(await page.locator(`[data-action="event"][data-value="${maps[mode]}"]`).getAttribute('data-locked'), 'false');
      await click(`[data-action="event"][data-value="${maps[mode]}"]`);
      await page.waitForSelector('.native-friendly');
      assert.equal(await slots(mode === 'Showdown' ? 'survi' : 'ftvst'), mode === 'Showdown' ? 10 : 6);
      assert.equal(await page.locator(`.native-friendly [data-native-path="event_icon_${mode === 'Showdown' ? 'survival' : 'brawlball'}"]`).count(), 1, 'source mode icon matches the selected map');
    }
    assert.equal(await profile(), before);
    if (!touch) {
      await page.setViewportSize({ width: 1180, height: 820 });
      assert.equal(await slots('ftvst'), 6);
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    const filename = touch ? 'compiled-touch.png' : 'compiled-desktop.png';
    await page.screenshot({ path: path.join(CONFIG.output, filename) }); report.screenshots.push(filename);
    await click('.native-friendly [data-action="friendly-play"]');
    await page.waitForSelector('.match-screen [data-action="pause"]');
    await click('.match-screen [data-action="pause"]');
    await click('dialog [data-action="exit"]');
    await page.waitForSelector('.native-friendly');
    assert.equal(await slots('ftvst'), 6);
    assert.equal(await profile(), before, 'compiled local match abort preserves profile');
    await click('.native-friendly [data-action="friendly-leave"]');
    await page.waitForFunction(() => document.body.dataset.screen === 'lobby');
    assert.equal(await profile(), before);
    await click('.native-home [data-action="modes"]');
    assert.equal(await page.locator(`[data-action="event"][data-value="${maps.BrawlBall}"]`).getAttribute('data-locked'), 'true');
    report.checks.push({ touch, slots: [6, 10, 6], friendlyBrawlBallAvailable: true, ordinaryBrawlBallLocked: true, matchStartedAndExited: true, profileUnchanged: true });
    await context.close(); page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.unexpectedHttp, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
}
