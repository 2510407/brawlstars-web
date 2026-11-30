import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/records',
  timeout: 60000,
  profileKey: 'brawlstars.dev.profile.v1',
};
const ASSETS = fileURLToPath(new URL('../../../public/assets/native/records/', import.meta.url));
const graph = JSON.parse(await readFile(path.join(ASSETS, 'ui.json'), 'utf8'));
const data = JSON.parse(await readFile(path.join(ASSETS, 'data.json'), 'utf8'));
const SOURCE = {
  build: 'f6042f86059ba0918183f5f36bf56c93e8ef891351d760a589756fe265860e80',
  exports: { records_center: 270, records_item: 261, records_screen_header: 158, records_info_screen_center: 793 },
  graphURL: '/assets/native/records/ui.json',
  dataURL: '/assets/native/records/data.json',
};
assert.equal(graph.source.sourceSha256, SOURCE.build, 'checked-in Records graph matches the runtime source build');
assert.equal(data.source.sceneSha256, SOURCE.build, 'checked-in Records data matches the runtime source build');
for (const [name, id] of Object.entries(SOURCE.exports)) assert.equal(graph.exports[name], id, `source export ${name} keeps ID ${id}`);
assert.equal(data.records.length, 977, 'complete checked-in Records catalogue is available');
const sourceArtworkURLs = new Set(Object.values(graph.sprites ?? {}).flatMap(sprite => (sprite.tiles ?? [sprite]).map(tile => tile.path).filter(Boolean)));
assert.ok(sourceArtworkURLs.size > 0, 'source graph declares artwork URLs');

const report = {
  status: 'running', url: CONFIG.url, nativeAndroidComparison: 'unrun',
  fixture: { version: 1, trophies: { shelly: 10 }, wins: 0, highestTrophies: 75 },
  source: { build: SOURCE.build, exports: SOURCE.exports, graphURL: SOURCE.graphURL, dataURL: SOURCE.dataURL, artworkURLs: [...sourceArtworkURLs] },
  checks: [], errors: [], failedRequests: [], expectedAudioAborts: [], unexpectedHttp: [], expectedHttp: [], screenshots: [],
};
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let activePage = null;
const expected503 = new Set();
const touchPages = new WeakSet();

function profileFixture() {
  return { version: 1, trophies: { shelly: 10 }, wins: 0, statistics: { highestTrophies: 75, wins3v3: 0, winsShowdown: 0 } };
}

async function createPage({ width = 1280, height = 720, touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await context.addInitScript(({ key, fixture }) => localStorage.setItem(key, JSON.stringify(fixture)), { key: CONFIG.profileKey, fixture: profileFixture() });
  const page = await context.newPage();
  if (touch) touchPages.add(page);
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push({ message: error.message, url: page.url() }));
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    const audioAbort = item.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(item.url);
    (audioAbort ? report.expectedAudioAborts : report.failedRequests).push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() }, pathname = new URL(response.url()).pathname;
    (response.status() === 503 && expected503.has(pathname) ? report.expectedHttp : report.unexpectedHttp).push(item);
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  return { context, page };
}

async function clickAction(page, selector) {
  const target = page.locator(selector);
  if (touchPages.has(page)) await target.tap(); else await target.click();
}
async function openTrophies(page) {
  await clickAction(page, '.native-home [data-action="trophies"]');
  await page.waitForSelector('.native-trophies .native-trophy-scroll');
}
async function openRecords(page) {
  await clickAction(page, '.native-trophies [data-native-path="trophy_track_screen_header/button_records"]');
}
async function storedProfile(page) { return page.evaluate(key => localStorage.getItem(key), CONFIG.profileKey); }
async function assertReadOnly(page, before, message) { assert.equal(await storedProfile(page), before, message); }
async function close(context) { for (const page of context.pages()) await page.waitForLoadState('networkidle'); await context.close(); }
async function waitRecords(page) { await page.waitForSelector('dialog.native-records[aria-label="RECORDS"]'); }
async function renderedSourceArtwork(page) {
  const hrefs = await page.locator('.native-records-item svg image').evaluateAll(images => images.map(image => image.getAttribute('href') ?? image.getAttributeNS('http://www.w3.org/1999/xlink', 'href')).filter(Boolean));
  assert.ok(hrefs.length, 'visible Records rows include rendered source artwork');
  for (const href of hrefs) assert.ok(sourceArtworkURLs.has(href), `rendered artwork URL ${href} is declared by the checked-in source graph`);
  return hrefs;
}

try {
  const run = await createPage(); activePage = run.page;
  const before = await storedProfile(run.page);
  await openTrophies(run.page);
  assert.equal(await run.page.locator('.native-trophies [data-native-path="trophy_track_screen_header/button_records"]').getAttribute('data-action'), 'trophy-records');
  await openRecords(run.page); await waitRecords(run.page);
  const records = run.page.locator('dialog.native-records');
  assert.equal(await records.getAttribute('aria-label'), 'RECORDS');
  assert.equal(await records.getAttribute('data-records-status'), 'local-catalogue');
  for (const [name, id] of Object.entries(SOURCE.exports)) assert.equal(graph.exports[name], id, `${name} source ID was verified`);
  await run.page.waitForSelector('.native-records-item svg');
  const artworkAtStart = await renderedSourceArtwork(run.page);
  assert.equal(await run.page.locator('.native-trophy-notice').count(), 0, 'Records entry does not open the generic Highest trophies notice');

  const scroll = records.locator('.native-records-scroll');
  await scroll.evaluate(element => { element.scrollTop = 6; });
  const firstRow = records.locator('.native-records-item').first();
  const recordId = await firstRow.getAttribute('data-record-id');
  const tab2 = firstRow.locator('[data-action^="records-tier:"][data-action$=":1"]');
  if (await tab2.count()) {
    const scrollBeforeTab = await scroll.evaluate(element => element.scrollTop);
    await tab2.click();
    await run.page.waitForFunction(id => document.querySelector(`.native-records-item[data-record-id="${CSS.escape(id)}"] [data-action$=":1"]`)?.getAttribute('aria-pressed') === 'true', recordId);
    await run.page.waitForFunction(value => Math.abs((document.querySelector('.native-records-scroll')?.scrollTop ?? 0) - value) < 2, scrollBeforeTab);
    assert.equal(await scroll.evaluate(element => element.scrollTop), scrollBeforeTab, 'selecting tab 2 preserves the Records scroll position');
    assert.equal(await firstRow.getAttribute('data-record-id'), recordId, 'selecting tab 2 keeps the row in place');
    assert.equal(await firstRow.locator('[data-action^="records-tier:"][data-action$=":1"]').getAttribute('data-action'), `records-tier:${recordId}:1`);
    await scroll.evaluate(element => { element.scrollTop += 6; });
    await run.page.waitForFunction(action => document.activeElement?.getAttribute('data-action') === action, `records-tier:${recordId}:1`);
  }
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await run.page.waitForFunction(() => document.querySelector('.native-records-scroll')?.scrollTop > 0);
  const virtualized = await records.locator('.native-records-item').evaluateAll(nodes => ({ count: nodes.length, first: nodes[0]?.dataset.recordId, height: document.querySelector('.native-records-items')?.style.height }));
  assert.ok(virtualized.count > 0 && virtualized.count < data.records.length, `rows are virtualized (${virtualized.count}/${data.records.length})`);
  assert.ok(parseFloat(virtualized.height) > virtualized.count * 100, 'virtual list keeps a full scroll extent larger than its rendered window');
  const scrollBeforeResize = await scroll.evaluate(element => element.scrollTop);
  await run.page.setViewportSize({ width: 1280, height: 844 });
  await run.page.waitForFunction(value => { const el = document.querySelector('.native-records-scroll'); return el && Math.abs(el.scrollTop - Math.min(value, el.scrollHeight - el.clientHeight)) < 2; }, scrollBeforeResize);
  assert.ok(await records.locator('.native-records-item').count() > 0);
  await run.page.screenshot({ path: path.join(CONFIG.output, 'records-desktop-1280x844.png') }); report.screenshots.push('records-desktop-1280x844.png');

  await scroll.evaluate(element => { element.scrollTop = Math.min(element.scrollHeight - element.clientHeight, 420); });
  const scrollForInfo = await scroll.evaluate(element => element.scrollTop);
  await clickAction(run.page, '.native-records [data-action="records-info"]');
  await run.page.waitForSelector('.native-records-information');
  const infoRoot = graph.clips[graph.exports.records_info_screen_center];
  const independent = infoRoot.frames.at(-1).filter(([index]) => infoRoot.names[index] !== 'max_rewards');
  for (const [index, matrix] of independent) {
    const sourcePath = `records_info_screen_center/${infoRoot.names[index] || `@${index}`}`;
    const expected = `matrix(${graph.matrices[matrix].join(' ')})`;
    await run.page.waitForFunction(({ sourcePath, expected }) => [...document.querySelectorAll('.native-records-information [data-native-path]')].find(node => node.getAttribute('data-native-path') === sourcePath)?.parentElement?.getAttribute('transform') === expected, { sourcePath, expected });
  }
  assert.equal(await records.locator('.native-records-information [data-native-path="records_info_screen_center/max_rewards"]').count(), 0, 'account-specific battle card remains unavailable');
  assert.equal(await records.locator('.native-records-information [data-native-path="records_info_screen_center/ok_button"]').count(), 1, 'information view uses source Records information control');
  assert.match(await records.locator('.native-records-information').textContent(), /GOT IT!/i, 'source information view exposes its GotIt action');
  assert.equal(await records.locator('.native-records-information').locator('text=Highest trophies').count(), 0, 'information view is not generic Highest trophies content');
  await clickAction(run.page, '.native-records [data-action="records-info-close"]');
  await run.page.waitForSelector('.native-records-information', { state: 'detached' });
  await run.page.waitForFunction(value => Math.abs((document.querySelector('.native-records-scroll')?.scrollTop ?? 0) - value) < 2, scrollForInfo);
  assert.equal(await records.getAttribute('aria-label'), 'RECORDS', 'GotIt returns to the Records dialog');
  await clickAction(run.page, '.native-records [data-action="records-tooltip"]');
  await run.page.waitForSelector('.native-text-popover[role="tooltip"]');
  assert.match(await records.locator('.native-text-popover').textContent(), /Earn Record Points/);
  await run.page.keyboard.press('Escape');
  await run.page.waitForSelector('.native-text-popover', { state: 'detached' });
  assert.equal(await records.count(), 1, 'Escape closes the tooltip before its Records owner');
  await run.page.keyboard.press('Escape');
  await run.page.waitForSelector('dialog.native-records', { state: 'detached' });
  assert.equal(await run.page.locator('.native-trophies').count(), 1, 'Escape from Records returns to its Trophy parent');
  await openRecords(run.page); await waitRecords(run.page);
  await clickAction(run.page, '.native-records [data-native-path="records_screen_header/button_home"]');
  await run.page.waitForSelector('dialog.native-records,.native-trophies', { state: 'detached' });
  await run.page.waitForSelector('.native-trophies', { state: 'detached' });
  assert.equal(await run.page.locator('.native-home').isVisible(), true, 'Records Home button returns to the lobby');
  await assertReadOnly(run.page, before, 'Records navigation and tier selection must not mutate profile storage');
  await close(run.context);
  report.checks.push('Trophy Records entry opens the native source-backed RECORDS dialog; tier selection, virtual scroll, resize, source information, GotIt, Escape parent return, lobby return and unchanged profile');

  const touch = await createPage({ width: 844, height: 390, touch: true }); activePage = touch.page;
  const touchBefore = await storedProfile(touch.page);
  await openTrophies(touch.page); await openRecords(touch.page); await waitRecords(touch.page);
  await touch.page.waitForSelector('.native-records-item svg');
  await renderedSourceArtwork(touch.page);
  assert.equal(await touch.page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  await touch.page.screenshot({ path: path.join(CONFIG.output, 'records-touch-844x390.png') }); report.screenshots.push('records-touch-844x390.png');
  await touch.page.keyboard.press('Escape'); await touch.page.waitForSelector('dialog.native-records', { state: 'detached' });
  await assertReadOnly(touch.page, touchBefore, 'touch Records navigation must not mutate profile storage');
  await close(touch.context);
  report.checks.push('Touch 844x390 source-backed Records dialog captured without profile writes');

  const recordsPath = SOURCE.graphURL;
  const retry = await createPage(); activePage = retry.page;
  const retryBefore = await storedProfile(retry.page);
  expected503.add(recordsPath);
  await retry.page.route(`**${recordsPath}`, route => route.fulfill({ status: 503, body: 'Injected Records source failure', headers: { 'cache-control': 'no-store' } }), { times: 1 });
  await openTrophies(retry.page); await openRecords(retry.page);
  await retry.page.waitForSelector('dialog.native-notice');
  assert.match(await retry.page.locator('dialog.native-notice').innerText(), /COULD NOT LOAD/i);
  assert.equal(await retry.page.locator('.native-trophy-notice').count(), 0, 'failed Records loading is not the generic Highest trophies action');
  await clickAction(retry.page, 'dialog.native-notice [data-native-path="popup_generic/button_ok"]');
  await retry.page.waitForSelector('dialog.native-notice', { state: 'detached' });
  assert.equal(await retry.page.locator('.native-trophies').count(), 1, 'closing the load notice restores Trophy Road for retry');
  await openRecords(retry.page); await waitRecords(retry.page);
  await retry.page.waitForSelector('.native-records-item svg');
  await renderedSourceArtwork(retry.page);
  await assertReadOnly(retry.page, retryBefore, 'Records 503 and retry do not mutate profile storage');
  await close(retry.context);
  assert.equal(report.expectedHttp.length, 1, 'exactly one intentionally scoped Records graph 503 was observed');
  report.checks.push('One scoped /assets/native/records/ui.json 503 surfaces the load notice; closing it and retrying fetches source Records successfully');

  const pending = await createPage(); activePage = pending.page;
  const pendingBefore = await storedProfile(pending.page);
  let reached, release;
  const reachedRequest = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await pending.page.route(`**${recordsPath}`, async route => { reached(); await gate; await route.continue(); }, { times: 1 });
  await openTrophies(pending.page); await openRecords(pending.page); await reachedRequest;
  await pending.page.keyboard.press('Escape');
  await pending.page.waitForSelector('.native-records,.native-notice', { state: 'detached' }).catch(() => {});
  await pending.page.waitForSelector('.native-trophies');
  release();
  await pending.page.waitForLoadState('networkidle');
  assert.equal(await pending.page.locator('dialog.native-records,.native-notice').count(), 0, 'late Records resolution cannot reopen the dialog or load notice after ownership was cancelled');
  await assertReadOnly(pending.page, pendingBefore, 'Escape during Records loading does not mutate profile storage');
  await close(pending.context);
  report.checks.push('Escape cancels Records loading ownership; delayed source resolution cannot open Records afterward');

  assert.deepEqual(report.errors, [], 'no page errors');
  assert.deepEqual(report.failedRequests, [], 'no unexpected failed requests');
  assert.deepEqual(report.unexpectedHttp, [], 'no unexpected HTTP failures');
  assert.equal(report.expectedHttp.length, 1);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (activePage && !activePage.isClosed()) await activePage.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
