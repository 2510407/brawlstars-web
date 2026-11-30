import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker',
  timeout: 60000,
  profileKey: 'brawlstars.dev.profile.v1',
  archiveKey: 'brawlstars.dev.mapmaker.v1',
};
const GAME = JSON.parse(await readFile(fileURLToPath(new URL('../../../public/assets/game-data.json', import.meta.url)), 'utf8'));
const mapGraph = '/assets/native/mapmaker/ui.json';
const report = {
  status: 'running', url: CONFIG.url, nativeAndroidComparison: 'unrun', browserRun: true,
  fixture: { version: 1, selected: 'shelly', mode: 'GemGrab', arena: GAME.maps.find(map => map.GameModeVariation === 'GemGrab')?.Name, trophies: { shelly: 10 }, wins: 0 },
  dataClassification: 'Checked-in game data plus a synthetic local profile; no account or remote map data.',
  checks: [], errors: [], failedRequests: [], expectedAudioAborts: [], expectedLifecycleAborts: [], unexpectedHttp: [], expectedHttp: [], screenshots: [],
  runtimeContract: {
    entry: '[data-action="menu"] then [data-action="mapmaker"]',
    creation: 'dialog.native-mapmaker; [data-action="mapmaker:new"]; #mapmaker-name; [data-action="mapmaker:confirm"]',
    editor: 'canvas.mapmaker-canvas or .mapmaker-canvas canvas; mapmaker:tile:<code>, undo, redo, save, grid, quit',
    archive: 'window.__brawl.mapMaker.draft.rows and .archive.maps',
    projection: 'Use the live preview.project(x,y) method found on MapMakerView internals to choose an interior cell; never guess screen pixels.',
    storage: CONFIG.archiveKey,
  },
};

await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const contexts = [];
const pages = [];
const touchPages = new WeakSet();
const closingPages = new WeakSet();
const navigatingPages = new WeakSet();
const pendingRequests = new WeakMap();
const lifecycleRequests = new WeakMap();
const expected503 = new Set();

function profileFixture() {
  return {
    version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: report.fixture.arena,
    difficulty: 'Normal', trophies: { shelly: 10 }, wins: 0, played: 0, sound: true, music: true,
    volume: 0.35, history: [], favorite: 'shelly', statistics: { highestTrophies: 10, wins3v3: 0, winsShowdown: 0 },
  };
}

async function createPage({ width = 1280, height = 720, touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  contexts.push(context);
  await context.addInitScript(({ key, fixture }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(fixture));
  }, { key: CONFIG.profileKey, fixture: profileFixture() });
  const page = await context.newPage(); pages.push(page); if (touch) touchPages.add(page);
  const pending = new Set(); pendingRequests.set(page, pending);
  page.on('request', request => pending.add(request));
  page.on('requestfinished', request => pending.delete(request));
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push({ message: error.message, url: page.url() }));
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    pending.delete(request);
    const knownLifecycle = lifecycleRequests.get(request);
    if (item.error === 'net::ERR_ABORTED' && knownLifecycle) {
      report.expectedLifecycleAborts.push({ ...item, phase: knownLifecycle });
      return;
    }
    const expectedAudio = item.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(item.url);
    (expectedAudio ? report.expectedAudioAborts : report.failedRequests).push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() };
    const pathname = new URL(response.url()).pathname;
    (response.status() === 503 && expected503.has(pathname) ? report.expectedHttp : report.unexpectedHttp).push(item);
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  return page;
}

async function closePage(page) {
  await page.waitForLoadState('networkidle');
  for (const request of pendingRequests.get(page) ?? []) lifecycleRequests.set(request, 'in-flight-before-test-page-close');
  closingPages.add(page);
  await page.close();
}

async function clickTarget(page, locator) { if (touchPages.has(page)) await locator.tap(); else await locator.click(); }
async function clickAction(page, action, root = page) { await clickTarget(page, root.locator(`[data-action="${action}"]`)); }
async function profileState(page) {
  return page.evaluate(key => ({ storage: localStorage.getItem(key), memory: JSON.stringify(window.__brawl.store.value) }), CONFIG.profileKey);
}
async function assertProfileUnchanged(page, before, message) { assert.deepEqual(await profileState(page), before, message); }
async function mapProbe(page) {
  return page.evaluate(() => {
    const session = window.__brawl?.mapMaker;
    if (!session) return null;
    return { phase: session.phase, name: session.name, rows: session.draft?.rows ? [...session.draft.rows] : null,
      maps: session.archive?.maps?.map(record => ({ id: record.id, name: record.name, environment: record.environment, rows: [...record.rows] })) ?? null,
      dirty: session.dirty, canUndo: session.canUndo, canRedo: session.canRedo, tile: session.tile };
  });
}
async function openMapMaker(page, expectedFailure = false) {
  if (await page.locator('dialog.native-mapmaker').count()) return;
  if (!(await page.locator('[data-action="mapmaker"]').isVisible().catch(() => false))) await clickAction(page, 'menu');
  await clickAction(page, 'mapmaker');
  await page.waitForSelector('dialog.native-mapmaker,dialog.native-notice');
  if (!expectedFailure) assert.equal(await page.locator('dialog.native-mapmaker').count(), 1, 'Map Maker opens without a load notice');
}
async function canvasLocator(page) {
  const target = page.locator('canvas.mapmaker-canvas, .mapmaker-canvas canvas').first();
  await target.waitFor({ state: 'visible' });
  return target;
}
async function projectedCell(page, canvas, rows, paintCode) {
  const cell = await page.evaluate(({ rows, paintCode }) => {
    const projector = window.__brawl?.ui?.mapMakerView?.preview;
    if (!projector) throw new Error('MapMakerView does not expose its live preview.project(x,y) projection for pointer testing');
    for (let y = 2; y < rows.length - 2; y++) for (let x = 2; x < (rows[y]?.length ?? 0) - 2; x++) {
      if (/^\d$/.test(rows[y][x]) || rows[y][x] === paintCode) continue;
      const point = projector.project(x + 0.5, y + 0.5);
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) return { x, y, clientX: point.x, clientY: point.y };
    }
    throw new Error('No projected, non-spawn interior tile is available to paint');
  }, { rows, paintCode });
  const box = await canvas.boundingBox();
  assert.ok(box && cell.clientX >= box.x && cell.clientX <= box.x + box.width && cell.clientY >= box.y && cell.clientY <= box.y + box.height,
    'preview projection returns an on-canvas coordinate');
  return cell;
}
async function createDraft(page, name = 'Local Draft') {
  await clickAction(page, 'mapmaker:new', page.locator('dialog.native-mapmaker'));
  await page.locator('#mapmaker-name').fill(name);
  await clickAction(page, 'mapmaker:confirm', page.locator('dialog.native-mapmaker'));
  await page.waitForFunction(() => window.__brawl?.mapMaker?.phase === 'edit' && window.__brawl.mapMaker.draft);
  await canvasLocator(page);
}
async function paintOneCell(page) {
  const canvas = await canvasLocator(page), current = await mapProbe(page);
  const tileButton = page.locator('[data-action="mapmaker:tile:M"]');
  await tileButton.waitFor({ state: 'visible' });
  const action = await tileButton.getAttribute('data-action');
  assert.match(action ?? '', /^mapmaker:tile:.+/);
  await clickTarget(page, tileButton);
  const code = action.slice('mapmaker:tile:'.length);
  const cell = await projectedCell(page, canvas, current.rows, code);
  if (touchPages.has(page)) await page.touchscreen.tap(cell.clientX, cell.clientY);
  else { await page.mouse.move(cell.clientX, cell.clientY); await page.mouse.down(); await page.mouse.up(); }
  await page.waitForFunction(({ x, y, code }) => window.__brawl.mapMaker.draft.rows[y][x] === code, { x: cell.x, y: cell.y, code });
  return { cell, code };
}
async function gateNextGraph(page) {
  let reached; let release;
  const reachedRequest = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(`**${mapGraph}`, async route => { reached(new URL(route.request().url()).pathname); await gate; await route.continue(); }, { times: 1 });
  return { reachedRequest, release };
}

let activePage = null;
try {
  const desktop = await createPage(); activePage = desktop;
  const profileBefore = await profileState(desktop);
  await openMapMaker(desktop);
  assert.ok(await mapProbe(desktop), 'DEV probe exposes MapMakerSession');
  assert.equal((await mapProbe(desktop)).phase, 'list');
  await desktop.screenshot({ path: path.join(CONFIG.output, 'mapmaker-list-desktop.png') }); report.screenshots.push('mapmaker-list-desktop.png');
  await createDraft(desktop);
  const pristine = await mapProbe(desktop); assert.ok(pristine.rows?.length && pristine.rows[0].length);
  const archiveBefore = await desktop.evaluate(key => localStorage.getItem(key), CONFIG.archiveKey);
  const { cell, code } = await paintOneCell(desktop);
  const paintedRows = (await mapProbe(desktop)).rows;
  assert.notDeepEqual(paintedRows, pristine.rows, 'real pointer input paints the projected interior cell');
  await clickAction(desktop, 'mapmaker:undo');
  assert.deepEqual((await mapProbe(desktop)).rows, pristine.rows, 'undo restores the exact initial draft');
  await clickAction(desktop, 'mapmaker:redo');
  assert.deepEqual((await mapProbe(desktop)).rows, paintedRows, 'redo restores the painted draft');
  assert.equal(await desktop.evaluate(key => localStorage.getItem(key), CONFIG.archiveKey), archiveBefore, 'editing remains a local draft until save');
  await clickAction(desktop, 'mapmaker:save');
  await desktop.waitForFunction(() => window.__brawl?.mapMaker?.archive?.maps?.length === 1);
  const saved = await mapProbe(desktop), savedArchive = await desktop.evaluate(key => localStorage.getItem(key), CONFIG.archiveKey);
  assert.notEqual(savedArchive, archiveBefore, 'save commits the local archive');
  assert.equal(saved.maps[0].name, 'Local Draft'); assert.deepEqual(saved.maps[0].rows, paintedRows);
  assert.deepEqual(JSON.parse(savedArchive).records[0].rows, paintedRows, 'saved archive stores the painted map rows');
  await desktop.screenshot({ path: path.join(CONFIG.output, 'mapmaker-editor-desktop.png') }); report.screenshots.push('mapmaker-editor-desktop.png');
  await assertProfileUnchanged(desktop, profileBefore, 'create, paint, undo, redo and save never modify profile memory or storage');

  for (const request of pendingRequests.get(desktop) ?? []) lifecycleRequests.set(request, 'in-flight-before-test-reload');
  navigatingPages.add(desktop);
  try { await desktop.reload(); } finally { navigatingPages.delete(desktop); }
  await desktop.waitForSelector('.native-home');
  await assertProfileUnchanged(desktop, profileBefore, 'reload preserves the original profile fixture');
  await openMapMaker(desktop);
  assert.equal((await mapProbe(desktop)).maps.length, 1, 'reload constructs the local archive from browser storage');
  const cardMenu = desktop.locator(`[data-action="mapmaker:record-menu:${saved.maps[0].id}"]`);
  await cardMenu.waitFor({ state: 'visible' });
  await clickTarget(desktop, cardMenu);
  await clickAction(desktop, `mapmaker:play:${saved.maps[0].id}`);
  await desktop.waitForFunction(() => window.__brawl?.screen === 'match' && window.__brawl?.match);
  assert.equal(await desktop.evaluate(() => window.__brawl.match.ranked), false, 'playing a saved local map starts an unranked match');
  const rowsBeforeMatch = saved.maps[0].rows;
  await clickAction(desktop, 'pause'); await clickAction(desktop, 'exit', desktop.locator('dialog'));
  await desktop.waitForFunction(() => document.body.dataset.screen === 'mapmaker' && window.__brawl?.mapMaker?.phase === 'edit');
  assert.deepEqual((await mapProbe(desktop)).rows, rowsBeforeMatch, 'pause EXIT returns to the saved map editor with the same draft');
  await assertProfileUnchanged(desktop, profileBefore, 'local map match and pause EXIT do not alter profile state');
  const reopenedCanvas = await canvasLocator(desktop);
  await desktop.setViewportSize({ width: 1024, height: 768 });
  await desktop.waitForFunction(() => window.__brawl?.ui?.mapMakerView != null || document.querySelector('.mapmaker-canvas'));
  const resizedCanvas = await canvasLocator(desktop);
  const resizedBounds = await resizedCanvas.evaluate(node => {
    const rect = node.getBoundingClientRect(); return { width: Math.round(rect.width), height: Math.round(rect.height) };
  });
  assert.deepEqual(resizedBounds, { width: 1024, height: 768 }, 'resize updates the map canvas to the new viewport');
  assert.deepEqual((await mapProbe(desktop)).rows, paintedRows, 'resize preserves the open draft');
  const gridBefore = await desktop.evaluate(() => window.__brawl.mapMaker.grid);
  await clickAction(desktop, 'mapmaker:grid');
  assert.equal(await desktop.evaluate(() => window.__brawl.mapMaker.grid), !gridBefore, 'grid action toggles its editor state');
  await clickAction(desktop, 'mapmaker:grid');
  assert.equal(await desktop.evaluate(() => window.__brawl.mapMaker.grid), gridBefore, 'grid action can restore its original state');
  await clickAction(desktop, 'mapmaker:quit'); await pageWaitForMapPhase(desktop, 'list');
  const savedCard = desktop.locator(`[data-action="mapmaker:open:${saved.maps[0].id}"]`);
  await clickTarget(desktop, savedCard);
  await pageWaitForMapPhase(desktop, 'edit');
  assert.deepEqual((await mapProbe(desktop)).rows, paintedRows, 'opening the saved card restores the archive snapshot');
  const disposedCanvas = await canvasLocator(desktop);
  const draftBeforeDispose = (await mapProbe(desktop)).rows;
  await desktop.evaluate(() => {
    window.__mapmakerDisposedCanvas = document.querySelector('canvas.mapmaker-canvas, .mapmaker-canvas canvas');
    window.__mapmakerDisposedHost = document.querySelector('dialog.native-mapmaker');
  });
  await clickAction(desktop, 'mapmaker:quit'); await pageWaitForMapPhase(desktop, 'list');
  assert.equal(await disposedCanvas.count(), 0, 'the prior editor canvas is detached after leaving the editor');
  assert.deepEqual((await mapProbe(desktop)).rows, draftBeforeDispose, 'disposing the view does not mutate its session draft');
  await desktop.evaluate(() => { window.__mapmakerDisposedSession = window.__brawl.mapMaker; });
  await desktop.keyboard.press('Escape');
  await desktop.waitForFunction(() => document.body.dataset.screen === 'lobby' && window.__brawl?.mapMaker === null);
  assert.equal(await desktop.evaluate(() => window.__brawl.ui.mapMakerView), null, 'MapMakerView reference is cleared after disposal');
  assert.equal(await desktop.evaluate(() => {
    const canvas = window.__mapmakerDisposedCanvas;
    const host = window.__mapmakerDisposedHost;
    if (!canvas || !host) return false;
    host.append(canvas);
    canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 21, clientX: 20, clientY: 20 }));
    canvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 21, clientX: 20, clientY: 20 }));
    return !host.isConnected;
  }), true, 'pointer events on a detached, disposed editor host cannot reenter the page');
  assert.deepEqual(await desktop.evaluate(() => [...window.__mapmakerDisposedSession.draft.rows]), draftBeforeDispose, 'events dispatched to the disposed canvas cannot change the retained session draft');
  await assertProfileUnchanged(desktop, profileBefore, 'quit and editor disposal do not alter profile state');
  report.checks.push('Desktop pipeline creates a draft, paints a projected cell with pointer input, undo/redo, saves/reloads the archive, launches a saved map unranked through its record menu, exits pause back to the same draft, reopens the saved card, resizes, toggles the grid, and disposes the editor without profile writes.');
  await closePage(desktop);

  const touch = await createPage({ width: 844, height: 390, touch: true }); activePage = touch;
  const touchBefore = await profileState(touch);
  await openMapMaker(touch); await createDraft(touch, 'Touch Draft');
  assert.equal(await touch.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  await touch.screenshot({ path: path.join(CONFIG.output, 'mapmaker-touch-844x390.png') }); report.screenshots.push('mapmaker-touch-844x390.png');
  await assertProfileUnchanged(touch, touchBefore, 'touch editor startup preserves profile');
  await clickAction(touch, 'mapmaker:quit');
  await clickAction(touch, 'mapmaker:discard');
  await pageWaitForMapPhase(touch, 'list');
  await touch.keyboard.press('Escape');
  await touch.waitForFunction(() => document.body.dataset.screen === 'lobby');
  await assertProfileUnchanged(touch, touchBefore, 'touch quit preserves profile');
  report.checks.push('Touch 844x390 opens Map Maker, renders the editor canvas and returns to its local list.');
  await closePage(touch);

  const retry = await createPage(); activePage = retry;
  const retryBefore = await profileState(retry);
  await retry.route(`**${mapGraph}`, async route => {
    expected503.add(mapGraph);
    await route.fulfill({ status: 503, body: 'Injected local Map Maker graph failure', headers: { 'cache-control': 'no-store' } });
  }, { times: 1 });
  await openMapMaker(retry, true);
  await retry.waitForSelector('dialog.native-notice');
  assert.match(await retry.locator('dialog.native-notice').innerText(), /COULD NOT LOAD/i);
  await clickTarget(retry, retry.locator('dialog.native-notice [data-native-path="popup_generic/button_ok"]'));
  await retry.waitForSelector('dialog.native-notice', { state: 'detached' });
  await openMapMaker(retry);
  assert.ok(await mapProbe(retry), 'Map Maker retries after its source graph recovers');
  await assertProfileUnchanged(retry, retryBefore, 'a scoped graph 503 and retry leave profile unchanged');
  await closePage(retry);
  assert.equal(report.expectedHttp.length, 1, 'exactly one expected local graph 503 was observed');
  report.checks.push('A scoped 503 displays the native notice; retry opens the Map Maker list without profile writes.');

  const pending = await createPage(); activePage = pending;
  const pendingBefore = await profileState(pending), gate = await gateNextGraph(pending);
  await clickAction(pending, 'menu'); await clickAction(pending, 'mapmaker');
  assert.equal(await gate.reachedRequest, mapGraph, 'Map Maker waits for its lazy graph');
  await clickAction(pending, 'cancel-load', pending.locator('.asset-loading'));
  await pending.waitForFunction(() => !document.querySelector('.asset-loading'));
  const lateResponse = pending.waitForResponse(response => new URL(response.url()).pathname === mapGraph && response.status() === 200);
  gate.release(); await lateResponse;
  await pending.waitForFunction(() => window.__brawl?.assets?.mapMaker !== null);
  await pending.waitForFunction(() => document.body.dataset.screen === 'lobby');
  assert.equal(await pending.locator('dialog.native-mapmaker,dialog.native-notice').count(), 0, 'late graph response after cancellation cannot reopen the editor or notice');
  await assertProfileUnchanged(pending, pendingBefore, 'cancelling graph loading leaves profile unchanged');
  await closePage(pending);
  report.checks.push('Cancelling pending Map Maker graph loading makes its late response inert.');

  assert.deepEqual(report.errors, [], 'no page errors');
  assert.deepEqual(report.failedRequests, [], 'no unexpected failed requests');
  assert.deepEqual(report.unexpectedHttp, [], 'no unexpected HTTP failures');
  assert.equal(report.expectedHttp.length, 1);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error?.stack ?? String(error); process.exitCode = 1;
  if (activePage && !activePage.isClosed()) await activePage.screenshot({ path: path.join(CONFIG.output, 'failure.png') }).catch(() => {});
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser.close();
  await writeFile(path.join(CONFIG.output, 'verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function pageWaitForMapPhase(page, phase) {
  await page.waitForFunction(expected => window.__brawl?.mapMaker?.phase === expected, phase);
}
