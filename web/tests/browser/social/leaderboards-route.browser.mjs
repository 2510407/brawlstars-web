import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';

const baseUrl = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/leaderboards-route';
const graphPath = '/assets/native/leaderboards/ui.json';
const report = {
  status: 'running', baseUrl,
  contract: 'Default client uses a deterministic fictional local provider and reads only the local profile for its personal row. No remote endpoint is called.',
  fixtures: ['Synthetic local profile values', 'Synthetic local Map Maker archive record'],
  limits: ['Requires an already running app at BRAWL_URL; this script does not start a server.', 'The bundle field distinguishes dev sources from compiled application. No Android comparison.'],
  cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], unexpectedHttp: [], expected503: [], bundle: null,
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });

async function fresh({ width, height, touch = false, graphMode = 'normal' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
  await context.addInitScript(() => {
    localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Synthetic Player', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: { shelly: 123 }, wins: 7, played: 9, sound: false, music: false, volume: 0.35, history: [] }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText, resourceType: request.resourceType() };
    (item.error === 'net::ERR_ABORTED' && item.resourceType === 'media' ? report.expectedMediaAborts : report.failedRequests).push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() };
    (graphMode === '503-once' && response.status() === 503 && new URL(response.url()).pathname === graphPath ? report.expected503 : report.unexpectedHttp).push(item);
  });
  let graphSeen = 0, releaseGraph;
  page.on('request', request => { if (new URL(request.url()).pathname === graphPath) graphSeen++; });
  if (graphMode === '503-once') {
    let failed = false;
    await page.route(`**${graphPath}`, async route => {
      if (!failed) { failed = true; await route.fulfill({ status: 503, body: 'Synthetic targeted 503' }); }
      else await route.continue();
    });
  } else if (graphMode === 'bad-hash-once') {
    let corrupted = false;
    await page.route(`**${graphPath}`, async route => {
      if (!corrupted) {
        corrupted = true;
        const response = await route.fetch();
        await route.fulfill({ response, body: `${await response.text()} ` });
      } else await route.continue();
    });
  } else if (graphMode === 'delay-once') {
    await page.route(`**${graphPath}`, async route => {
      if (graphSeen === 1) {
        await new Promise(resolve => { releaseGraph = resolve; });
        await route.continue();
      } else await route.continue();
    });
  }
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.native-home');
  const entry = await page.locator('script[type="module"][src^="/assets/index-"],script[type="module"][src^="/src/main.ts"]').getAttribute('src');
  report.bundle = { path: entry, sha256: createHash('sha256').update(await (await page.request.get(new URL(entry, baseUrl).href)).body()).digest('hex') };
  const profileBefore = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
  const act = async (selector) => {
    const node = page.locator(selector).last();
    if (touch) await node.tap(); else await node.click();
  };
  return { context, page, act, profileBefore, release: () => releaseGraph?.(), graphCount: () => graphSeen };
}

async function openLeaderboardMenu(env) {
  const { page, act } = env;
  await act('[data-action="menu"]');
  await page.waitForSelector('.native-nav-menu');
  await act('[data-action="leaderboards"]');
}

async function close(env) {
  assert.equal(await env.page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), env.profileBefore, 'each route case preserves the local profile');
  await env.page.waitForLoadState('networkidle'); await env.context.close();
}

async function seedArchive(page) {
  await page.evaluate(async () => {
    const { catalogue } = await (await fetch('/assets/native/mapmaker/data.json')).json();
    const environment = catalogue.environments[0], rows = catalogue.templates[environment.template].rows;
    const records = Array.from({ length: 18 }, (_, index) => ({ id: `synthetic-gallery-map-${index}`, name: `Synth ${index}`, environment: environment.key, rows }));
    localStorage.setItem('brawlstars.dev.mapmaker.v1', JSON.stringify({ version: 1, build: catalogue.source.build.sha, templates: catalogue.source.csvSha256['csv_logic/map_templates.csv'], records }));
  });
}

try {
  for (const view of [{ width: 1280, height: 800, touch: false }, { width: 844, height: 390, touch: true }]) {
    const env = await fresh(view);
    const { page } = env;
    const profileBefore = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1') ?? '{}')));
    await openLeaderboardMenu(env);
    await page.waitForSelector('.native-leaderboards');
    await page.waitForFunction(() => document.querySelector('.native-leaderboards')?.dataset.leaderboardState === 'ready');
    assert.ok(await page.locator('.leaderboards-header [data-native-path^="leaderboards_screen_header"]').count() > 0, 'real native leaderboard header');
    assert.equal(await page.locator('.leaderboards-row').count(), 72, 'fictional local provider fills the native list');
    assert.match(await page.locator('.native-leaderboards').innerText(), /Synthetic Player/, 'personal row reads the local profile');
    for (const action of ['group:legacy', 'group:prestige', 'tab:heroes']) {
      await env.act(`[data-action="leaderboards:${action}"]`);
      await page.waitForFunction(() => document.querySelector('.native-leaderboards')?.dataset.leaderboardState === 'ready');
    }
    await env.act('[data-action="leaderboards:back"]');
    await page.waitForSelector('.native-leaderboards', { state: 'detached' });
    await page.waitForSelector('.native-home');
    await env.act('[data-action="menu"]'); await page.waitForSelector('.native-nav-menu');
    await env.act('[data-action="leaderboards"]'); await page.waitForSelector('.native-leaderboards');
    await page.waitForFunction(() => document.querySelector('.native-leaderboards')?.dataset.leaderboardState === 'ready');
    await env.act('[data-action="leaderboards:home"]');
    await page.waitForSelector('.native-leaderboards', { state: 'detached' });
    await page.waitForSelector('.native-home');
    await env.act('[data-action="brawlers"]');
    await page.waitForSelector('.native-collection');
    await page.locator('[data-action="close"]').first().click();
    await page.waitForSelector('.native-home');
    const profileAfter = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1') ?? '{}')));
    assert.equal(profileAfter, profileBefore, 'leaderboards navigation leaves local profile unchanged');
    report.cases.push({ name: 'menu route / populated local rows / back / brawlers / home', ...view, result: 'passed' });
    await close(env);
  }

  for (const mode of ['503-once', 'bad-hash-once']) {
    const env = await fresh({ width: 1280, height: 800, graphMode: mode });
    await openLeaderboardMenu(env);
    await env.page.waitForSelector('.native-notice');
    await env.page.locator('.native-notice [data-action="leaderboards"]').click();
    await env.page.waitForSelector('.native-leaderboards');
    await env.page.waitForFunction(() => document.querySelector('.native-leaderboards')?.dataset.leaderboardState === 'ready');
    assert.ok(env.graphCount() >= 2, 'retry refetches the targeted graph');
    report.cases.push({ name: mode + ' then fresh retry', result: 'passed', graphRequests: env.graphCount() });
    await close(env);
  }

  {
    const env = await fresh({ width: 1280, height: 800, graphMode: 'delay-once' });
    await env.act('[data-action="menu"]'); await env.page.waitForSelector('.native-nav-menu');
    const routeAction = env.page.locator('.native-nav-menu [data-action="leaderboards"]');
    await routeAction.click();
    await env.page.waitForSelector('.asset-loading');
    await env.page.keyboard.press('Escape');
    await env.page.waitForSelector('.native-nav-menu');
    env.release();
    await env.page.waitForLoadState('networkidle');
    assert.equal(await env.page.locator('.native-leaderboards').count(), 0, 'cancelled import cannot open route after resuming');
    report.cases.push({ name: 'delayed graph / Escape cancels pending route', result: 'passed' });
    await close(env);
  }

  {
    const env = await fresh({ width: 1280, height: 800 });
    await seedArchive(env.page);
    await env.act('[data-action="menu"]'); await env.page.waitForSelector('.native-nav-menu');
    await env.act('[data-action="mapmaker"]'); await env.page.waitForSelector('.native-mapmaker .mapmaker-scroll');
    const gallery = env.page.locator('.mapmaker-scroll');
    await gallery.evaluate(node => { node.scrollLeft = Math.min(160, node.scrollWidth); });
    const scrollBefore = await gallery.evaluate(node => node.scrollLeft);
    assert.ok(scrollBefore > 0, 'synthetic archive creates a scrollable gallery');
    const focusButton = env.page.locator('[data-action="mapmaker:leaderboards"]');
    await focusButton.focus();
    await focusButton.click();
    await env.page.waitForSelector('.native-leaderboards');
    await env.page.waitForFunction(() => document.querySelector('.native-leaderboards')?.dataset.leaderboardState === 'ready');
    await env.page.keyboard.press('Escape');
    await env.page.waitForSelector('.native-leaderboards', { state: 'detached' });
    assert.equal(await env.page.locator('.native-mapmaker').count(), 1);
    assert.equal(await gallery.evaluate(node => node.scrollLeft), scrollBefore, 'gallery scroll survives nested route');
    assert.equal(await env.page.evaluate(() => document.activeElement?.dataset.action), 'mapmaker:leaderboards', 'focus returns to gallery trigger');
    report.cases.push({ name: 'Map Maker gallery / nested leaderboard / back restores scroll and focus', result: 'passed', syntheticArchive: true });
    await close(env);
  }

  {
    const env = await fresh({ width: 1280, height: 800, graphMode: 'delay-once' });
    await env.act('[data-action="menu"]'); await env.page.waitForSelector('.native-nav-menu');
    await seedArchive(env.page);
    await env.act('[data-action="mapmaker"]'); await env.page.waitForSelector('.native-mapmaker .mapmaker-scroll');
    await env.page.locator('[data-action="mapmaker:leaderboards"]').click();
    await env.page.waitForSelector('.asset-loading');
    await env.page.keyboard.press('Escape');
    await env.page.waitForSelector('.native-mapmaker .mapmaker-scroll');
    env.release(); await env.page.waitForLoadState('networkidle');
    assert.equal(await env.page.locator('.native-leaderboards').count(), 0, 'cancelled nested load stays in gallery');
    report.cases.push({ name: 'Map Maker / delayed graph / Escape stays in gallery', result: 'passed', syntheticArchive: true });
    await close(env);
  }

  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedRequests, []);
  assert.deepEqual(report.unexpectedHttp, []);
  assert.equal(report.expected503.length, 1);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  const page = browser.contexts().flatMap(context => context.pages()).find(candidate => !candidate.isClosed());
  if (page) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
