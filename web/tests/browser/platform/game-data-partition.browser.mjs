import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { GAME_DATA_BUILD } from '../../../src/platform/data/game-data-build.ts';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = 'test-results/game-data-partition';
const profileKey = 'brawlstars.dev.profile.v1';
const combatBytes = await readFile(new URL(`../public${GAME_DATA_BUILD.combat.path}`, new URL("../../", import.meta.url)));
const report = { status: 'running', cases: [], bundleChecks: [], errors: { page: [], console: [], http: [], request: [] }, expected503: [] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const releases = [];
let active;
try {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    for (const scenario of ['detail-cancel', 'play-503', 'mapmaker-corrupt']) {
      const label = `${viewport.width}-${scenario}`;
      const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
      await context.addInitScript(key => localStorage.setItem(key, JSON.stringify({ version: 1, name: 'Data gate', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: {}, wins: 0, played: 0, sound: false, music: false, volume: .35, history: [] })), profileKey);
      const page = await context.newPage(); active = page; page.setDefaultTimeout(60000);
      const counts = { core: 0, combat: 0, monolithic: 0 };
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path === GAME_DATA_BUILD.core.path) counts.core++;
        if (path === GAME_DATA_BUILD.combat.path) counts.combat++;
        if (path === '/assets/game-data.json') counts.monolithic++;
      });
      page.on('pageerror', error => report.errors.page.push({ label, error: String(error) }));
      page.on('console', message => {
        if (message.type() !== 'error') return;
        if (scenario === 'play-503' && /503/.test(message.text()) && message.location().url.endsWith(GAME_DATA_BUILD.combat.path)) return;
        report.errors.console.push({ label, error: message.text() });
      });
      page.on('response', response => {
        if (response.status() < 400) return;
        const failure = { label, path: new URL(response.url()).pathname, status: response.status() };
        if (scenario === 'play-503' && failure.path === GAME_DATA_BUILD.combat.path && failure.status === 503) report.expected503.push(failure);
        else report.errors.http.push(failure);
      });
      page.on('requestfailed', request => {
        const path = new URL(request.url()).pathname, error = request.failure()?.errorText;
        if (error === 'net::ERR_ABORTED' && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(path)) return;
        report.errors.request.push({ label, path, error });
      });
      let first = true, release, started;
      const held = new Promise(resolve => { release = resolve; }); releases.push(release);
      const combatStarted = new Promise(resolve => { started = resolve; });
      await page.route(`**${GAME_DATA_BUILD.combat.path}`, async route => {
        if (!first) return route.continue();
        first = false; started();
        if (scenario === 'detail-cancel') { await held; return route.continue(); }
        if (scenario === 'play-503') return route.fulfill({ status: 503, body: 'Injected combat acquisition failure' });
        const corrupt = Buffer.from(combatBytes); corrupt[corrupt.length - 1] ^= 1;
        return route.fulfill({ status: 200, contentType: 'application/json', body: corrupt });
      });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.native-home');
      const bundle = await assertCompiledEntry(page);
      assert.equal(bundle.mode, 'compiled');
      report.bundleChecks.push({ ...bundle, caseLabel: label, viewport });
      assert.deepEqual(counts, { core: 1, combat: 0, monolithic: 0 }, 'boot only acquires core');
      const before = await page.evaluate(key => localStorage.getItem(key), profileKey);
      if (scenario === 'detail-cancel') {
        await page.locator('.native-home [data-action="brawlers"]').click();
        await page.waitForSelector('.native-collection');
        assert.equal(counts.combat, 0, 'collection does not require combat rows');
        const card = page.locator('.source-collection[data-value="shelly"]');
        await card.click(); await combatStarted;
        await page.locator('.asset-loading [data-action="cancel-load"]').click();
        const response = page.waitForResponse(response => response.url().endsWith(GAME_DATA_BUILD.combat.path));
        release(); await (await response).finished(); await page.waitForLoadState('networkidle');
        assert.equal(await page.locator('.native-brawler-detail').count(), 0, 'late hydration does not reopen cancelled detail');
        await card.click(); await page.waitForSelector('.native-brawler-detail');
        assert.equal(counts.combat, 1, 'completed shared data is reused');
        await page.keyboard.press('Escape');
      } else if (scenario === 'play-503') {
        await page.locator('.native-home [data-action="play"]').click();
        await page.waitForSelector('.native-notice');
        assert.equal(await page.locator('.match-screen').count(), 0, 'failed hydration does not construct a visible match');
        await page.keyboard.press('Escape');
        await page.locator('.native-home [data-action="play"]').click();
        await page.waitForSelector('.match-screen');
        assert.equal(counts.combat, 2);
      } else {
        const open = async () => {
          if (!await page.locator('.native-nav-menu').isVisible()) await page.locator('.native-home [data-action="menu"]').click();
          await page.locator('.native-nav-menu [data-action="mapmaker"]').click();
        };
        await open(); await page.waitForSelector('.native-notice');
        assert.match(await page.locator('.native-notice').textContent(), /source identity changed/);
        assert.equal(await page.locator('.native-mapmaker').count(), 0);
        await page.keyboard.press('Escape'); await open(); await page.waitForSelector('.native-mapmaker');
        await page.locator('[data-action="mapmaker:new"]').click();
        await page.locator('#mapmaker-name').fill('Partition gate');
        await page.locator('[data-action="mapmaker:confirm"]').click();
        await page.waitForSelector('canvas.mapmaker-canvas');
        assert.equal(counts.combat, 2);
      }
      await page.waitForLoadState('networkidle');
      assert.equal(await page.evaluate(key => localStorage.getItem(key), profileKey), before, 'acquisition does not mutate the profile');
      assert.equal(counts.monolithic, 0);
      report.cases.push({ label, viewport, scenario, counts, status: 'passed', profileUnchanged: true });
      await context.close();
    }
  }
  for (const errors of Object.values(report.errors)) assert.deepEqual(errors, []);
  assert.equal(report.expected503.length, 2);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (active && !active.isClosed()) await active.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  for (const release of releases) release();
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, failure: report.failure }));
