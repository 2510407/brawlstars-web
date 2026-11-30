import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/leaderboards-provider-dev';
const report = { status: 'running', url, fixture: 'Explicit synthetic provider rows/context; original published graph and font. No account or remote rankings.', android: 'unrun', cases: [], errors: [], failedRequests: [] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  for (const [width, height, touch] of [[1280, 720, false], [844, 390, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    page = await context.newPage(); page.setDefaultTimeout(30000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('requestfailed', request => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
    await page.route('**/leaderboards-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><head><style>@font-face{font-family:Lilita;src:url(/assets/font.ttf)}body{margin:0;background:#165bb2;font-family:Lilita}#host{position:absolute;inset:0}</style></head><body><div id="host"></div></body></html>' }));
    await page.goto(`${url}/leaderboards-fixture`);
    await page.evaluate(async () => {
      const [{ NativeUI }, { NativeLeaderboardsView }, { prepareRecruitRoadArtwork }] = await Promise.all([
        import('/src/ui/core/native.ts'), import('/src/ui/social/native-leaderboards.ts'), import('/src/ui/progression/recruit-road-data.ts'),
      ]);
      const [graph, texts] = await Promise.all(['/assets/native/leaderboards/ui.json', '/assets/native/texts.json'].map(async value => (await fetch(value)).json()));
      const native = new NativeUI(graph); await prepareRecruitRoadArtwork(native); await document.fonts.load('20px Lilita');
      const fixture = window.fixture = { mode: 'ready', requests: [], signals: [], pending: [], errors: [], closed: false, disposed: false };
      const provider = async (request, signal) => {
        fixture.requests.push(request); fixture.signals.push(signal);
        const mode = fixture.mode;
        if (mode === 'delay') return new Promise(resolve => fixture.pending.push(() => resolve({ kind: 'ready', snapshot: { request, rows: [], personal: null } })));
        if (mode === 'failed') throw new Error('Synthetic provider failure');
        if (mode === 'unavailable') return { kind: 'unavailable' };
        const club = request.listType === 2;
        const rows = mode === 'empty' ? [] : Array.from({ length: 24 }, (_, index) => club
          ? { kind: 'club', key: `synthetic-${index}`, ordinal: index, self: false, score: 1000-index, club: { name: `Synthetic Club ${index}`, icon: null, members: 3 } }
          : { kind: 'player', key: `synthetic-${index}`, ordinal: index, self: false, score: 1000-index, totalPrestige: index === 1 ? 5 : 0, player: index === 2 ? null : { name: `Synthetic Player ${index}`, icon: null } });
        if (mode === 'invalid') rows.push({ ...rows[0] });
        return { kind: 'ready', snapshot: { request, rows, personal: rows[0] ? { ...rows[0], key: 'synthetic-personal', self: true, ordinal: -1 } : null } };
      };
      fixture.view = new NativeLeaderboardsView(document.querySelector('#host'), {
        native, texts, backdrop: () => '', hero: 'ShotgunGirl', context: { region: 0, country: 'Synthetic Country', scope: 'region' }, provider,
        close: () => { fixture.closed = true; fixture.view.dispose(); }, home: () => { fixture.closed = true; fixture.view.dispose(); }, onError: error => fixture.errors.push(error.message),
      });
      fixture.view.focus();
    });
    const state = value => page.waitForSelector(`#host[data-leaderboard-state="${value}"]`);
    const click = async action => { const node = page.locator(`[data-action="leaderboards:${action}"]`).last(); if (touch) await node.tap(); else await node.click(); };
    await state('ready'); assert.equal(await page.locator('.leaderboards-row').count(), 24);
    assert.equal(await page.locator('[data-native-path="leaderboards_screen_header"]').count(), 1);
    assert.equal(await page.locator('[data-native-path="leaderboards_popup/player_position"]').count(), 1);
    await page.locator('.leaderboards-scroll').evaluate(node => { node.scrollTop = 200; });
    await page.evaluate(() => fixture.view.resize());
    assert.equal(await page.locator('.leaderboards-scroll').evaluate(node => node.scrollTop), 200);
    await click('tab:clubs'); await state('ready');
    assert.match(await page.locator('.leaderboards-row').first().innerHTML(), /Synthetic Club/);
    assert.equal(await page.locator('.leaderboards-scroll').evaluate(node => node.scrollTop), 0, 'category resets scroll');
    await click('group:legacy'); await state('ready');
    assert.equal(await page.evaluate(() => fixture.view.diagnostics.selection.listType), 6);
    await click('tab:heroes'); await state('ready');
    assert.deepEqual(await page.evaluate(() => fixture.view.diagnostics.selection), { group: 'legacy', listType: 5, hero: 'ShotgunGirl' });
    await click('scope:country'); await state('ready');
    assert.equal(await page.evaluate(() => fixture.requests.at(-1).scope), 'country');
    await page.setViewportSize({ width: width - 30, height }); await page.evaluate(() => fixture.view.resize());
    assert.equal(await page.locator('.leaderboards-row').count(), 24);
    await page.screenshot({ path: path.join(output, `synthetic-${width}.png`) });
    await page.evaluate(() => { fixture.mode = 'failed'; }); await click('scope:region'); await state('failed');
    assert.equal(await page.locator('.leaderboards-row').count(), 0);
    await page.evaluate(() => { fixture.mode = 'empty'; }); await click('retry'); await state('ready');
    assert.equal(await page.locator('.leaderboards-row').count(), 0); assert.equal(await page.locator('.leaderboards-status').count(), 0, 'ready empty is distinct from unavailable');
    await page.evaluate(() => { fixture.mode = 'invalid'; }); await click('scope:country'); await state('failed');
    assert.equal(await page.locator('.leaderboards-row').count(), 0, 'invalid snapshot publishes no partial rows');
    await page.evaluate(() => { fixture.mode = 'unavailable'; }); await click('retry'); await state('unavailable');
    assert.equal(await page.locator('.leaderboards-status').innerText(), 'Rankings are unavailable.');
    await page.evaluate(() => { fixture.mode = 'delay'; }); await click('scope:region'); await state('loading');
    await page.evaluate(() => { fixture.mode = 'ready'; }); await click('scope:country'); await state('ready');
    await page.evaluate(async () => { fixture.pending.splice(0).forEach(resolve => resolve()); await Promise.resolve(); });
    assert.equal(await page.locator('.leaderboards-row').count(), 24, 'late previous selection does not replace current rows');
    await page.evaluate(() => { fixture.mode = 'delay'; }); await click('scope:region'); await state('loading');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => fixture.closed && fixture.signals.at(-1).aborted), true);
    await page.evaluate(async () => { fixture.pending.splice(0).forEach(resolve => resolve()); await Promise.resolve(); });
    assert.equal(await page.locator('#host').getAttribute('data-leaderboard-state'), 'loading', 'disposed view cannot redraw');
    report.cases.push({ width, height, touch, status: 'passed', rows: 24, categoryScrollReset: true, resizePreservesScroll: true, clubsLegacyHeroScope: true, personalRow: true, failureRetry: true, invalidSnapshotAtomic: true, emptyDistinct: true, staleResponseRejected: true, disposeAborts: true });
    await page.waitForLoadState('networkidle'); await context.close(); page = null;
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close(); await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
