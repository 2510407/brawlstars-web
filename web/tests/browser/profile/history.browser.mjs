import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/battlelog', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], failures: [], injectedFailures: [], nativeAndroidComparison: 'unrun', matchOutcomes: 'induced local test fixtures' };
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  let injectFailure = true;
  page.on('response', response => { if (response.status() >= 400 && !(response.url().endsWith('/battlelog/ui.json') && response.status() === 500)) report.failures.push(`${response.status()} ${response.url()}`); });
  let release, requests = 0;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/native/battlelog/ui.json', async route => {
    requests++;
    if (injectFailure) { injectFailure = false; report.injectedFailures.push('battlelog/ui.json: HTTP 500'); await route.fulfill({ status: 500, body: 'Injected asset failure' }); }
    else { await gate; await route.continue(); }
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  assert.equal(requests, 0, 'Battle log must remain lazy');
  await page.locator('[data-action=history]').first().click();
  await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /HTTP 500/);
  await page.locator('.native-notice [data-action=close]').first().click();
  await page.locator('[data-action=history]').first().click();
  await page.waitForSelector('.asset-loading');
  await page.locator('[data-action=cancel-load]').click();
  release();
  await page.waitForResponse(response => response.url().endsWith('/battlelog/ui.json') && response.status() === 200);
  await page.locator('[data-action=history]').first().click();
  await page.waitForSelector('.native-history');
  assert.equal(await page.locator('.native-battlelog-entry').count(), 0);
  assert.match(await page.locator('.native-history').textContent(), /BATTLE LOGNO ENTRIES/);
  await page.screenshot({ path: `${CONFIG.output}/empty.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.native-history').count(), 0);
  report.checks.push('Lazy load, injected failure/retry, cancellation, empty native state and Escape');

  await page.evaluate(() => { window.__brawl.store.value.name = 'Ritmada'; });
  await page.locator('[data-action=play]').click();
  await page.waitForSelector('.match-screen');
  await page.evaluate(() => {
    const match = window.__brawl.match;
    match.result = { victory: true, rank: 1, kills: 0, trophyChange: 8, duration: match.time, mode: match.mode, team: match.player.team };
  });
  await page.waitForSelector('[data-action=result-proceed]');
  const saved = await page.evaluate(() => ({ played: window.__brawl.store.value.played, entry: window.__brawl.store.value.history[0] }));
  assert.equal(saved.played, 1);
  assert.equal(saved.entry.participants.length, 6);
  assert.equal(saved.entry.participants[0].name, 'Ritmada');
  assert.ok(saved.entry.arena);
  await page.locator('[data-action=result-proceed]').click();
  await page.locator('[data-action=lobby]').click();
  await page.waitForSelector('.native-home:not([hidden])');
  await page.locator('[data-action=history]').first().click();
  await page.waitForSelector('.native-battlelog-entry');
  assert.equal(await page.locator('.native-battlelog-entry image[href*="/battlelog/portraits/"]').count(), 6);
  assert.equal(await page.locator('[data-native-path$="/player_1/own_name_txt"]').textContent(), 'Ritmada');
  assert.equal(await page.locator('[data-native-path$="/result_txt"] text').getAttribute('fill'), '#00ff00');
  await page.locator('.native-history [data-action=close]').first().click();
  report.checks.push('Induced match completion records its actual six participants once and renders source portraits/name/result color');

  await page.evaluate(async () => {
    const { Match } = await import('/src/game/core/match.ts');
    const data = await (await fetch('/assets/game-data.json')).json();
    for (let index = 0; index < 12; index++) {
      const mode = ['GemGrab', 'Showdown', 'Bounty'][index % 3];
      const match = new Match(data, data.maps.find(arena => arena.GameModeVariation === mode), 'colt', 'Normal', 42 + index, 'Ritmada');
      const result = { victory: index % 3 === 0, rank: mode === 'Showdown' ? 5 : 2, kills: 2, trophyChange: index % 3 === 0 ? 8 : -5, duration: 125, mode, team: index % 3 === 0 ? 0 : index % 3 === 2 ? -1 : 0 };
      window.__brawl.store.complete(result, 'colt', { arena: match.arena.Name, fighters: match.fighters });
    }
    window.__brawl.store.value.history[0].date = new Date(Date.now() - 59000).toISOString();
    const legacy = { ...window.__brawl.store.value.history[0], date: new Date(Date.now() - 86400000).toISOString() };
    delete legacy.arena; delete legacy.participants;
    window.__brawl.store.value.history.push(legacy);
    const partial = { ...window.__brawl.store.value.history[0], participants: window.__brawl.store.value.history[0].participants.slice(0, 2) };
    window.__brawl.store.value.history.push(partial);
    window.__brawl.store.save();
  });
  await page.reload();
  await page.waitForSelector('.native-home');
  await page.locator('[data-action=history]').first().click();
  await page.waitForSelector('.native-history');
  const rows = page.locator('.native-battlelog-entry');
  assert.equal(await rows.count(), 15);
  assert.equal(await rows.nth(1).locator('image[href*="/battlelog/portraits/"]').count(), 10);
  for (const index of [13, 14]) assert.equal(await rows.nth(index).locator('image[href*="/battlelog/portraits/"]').count(), 1, 'Legacy/partial snapshot must not invent other players');
  await page.waitForFunction(() => document.querySelector('.native-battlelog-entry [data-native-path$="/time_txt"]')?.textContent.includes('1m'), undefined, { timeout: 5000 });
  await page.screenshot({ path: `${CONFIG.output}/desktop.png` });
  report.checks.push('All three mode cards, ten-player solo snapshot, legacy migration, whole-snapshot discard and live age boundary');

  const scroll = page.locator('.native-battlelog-list');
  await scroll.evaluate(element => { element.scrollTop = 800; });
  const logical = await scroll.evaluate(element => element.scrollTop / Number(element.closest('dialog').style.getPropertyValue('--ui-scale')));
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(expected => {
    const dialog = document.querySelector('.native-history'), list = dialog?.querySelector('.native-battlelog-list');
    return list && Math.abs(list.scrollTop / Number(dialog.style.getPropertyValue('--ui-scale')) - expected) < 3;
  }, logical);
  await page.screenshot({ path: `${CONFIG.output}/mobile.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => Number(document.querySelector('.native-history')?.style.getPropertyValue('--ui-scale')) < 0.4);
  await page.screenshot({ path: `${CONFIG.output}/portrait.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  report.checks.push('Scrollable native list preserves logical offset at 844x390, portrait layout and clean close');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failures, []);
  report.status = 'passed';
  report.checks.forEach(check => console.log(`PASS ${check}`));
} catch (error) {
  report.status = 'failed'; report.failures.push(error.message); throw error;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
