import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://localhost:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/mapmaker-storage',
  timeout: 60000,
  profileKey: 'brawlstars.dev.profile.v1',
  archiveKey: 'brawlstars.dev.mapmaker.v1',
};
const report = {
  status: 'running', url: CONFIG.url, browserRun: true,
  fixture: 'Synthetic local profile only; maps are named test fixtures and stay in the browser profile.',
  checks: [], errors: [], failedRequests: [], expectedAudioAborts: [], unexpectedHttp: [],
};

await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const contexts = [];
const pages = [];
const initializedContexts = new WeakSet();
let activePage = null;

function profileFixture() {
  return {
    version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: '',
    difficulty: 'Normal', trophies: { shelly: 10 }, wins: 0, played: 0,
    sound: true, music: true, volume: 0.35, history: [], favorite: 'shelly',
    statistics: { highestTrophies: 10, wins3v3: 0, winsShowdown: 0 },
  };
}

async function createPage({ context = null, delayArchiveLock = false } = {}) {
  if (!context) {
    context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    contexts.push(context);
  }
  if (!initializedContexts.has(context)) {
    initializedContexts.add(context);
    await context.addInitScript(({ profileKey, profile, archiveKey, delayArchiveLock }) => {
      if (localStorage.getItem(profileKey) === null) localStorage.setItem(profileKey, JSON.stringify(profile));
      window.__mapmakerProfileSetCalls = 0;
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === profileKey) window.__mapmakerProfileSetCalls++;
        return originalSetItem.call(this, key, value);
      };
      if (delayArchiveLock && navigator.locks) {
        const originalRequest = navigator.locks.request.bind(navigator.locks);
        let markReached;
        let releaseLock;
        const reached = new Promise(resolve => { markReached = resolve; });
        const gate = new Promise(resolve => { releaseLock = resolve; });
        window.__mapmakerArchiveLock = {
          reached: false,
          waitUntilReached: () => reached,
          release: () => releaseLock(),
        };
        navigator.locks.request = async function(...args) {
          if (args[0] === archiveKey) {
            window.__mapmakerArchiveLock.reached = true;
            markReached();
            await gate;
          }
          return originalRequest(...args);
        };
      }
    }, { profileKey: CONFIG.profileKey, profile: profileFixture(), archiveKey: CONFIG.archiveKey, delayArchiveLock });
  }

  const page = await context.newPage();
  pages.push(page);
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push({ message: error.message, url: page.url() }));
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText ?? 'unknown' };
    (item.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(item.url) ? report.expectedAudioAborts : report.failedRequests).push(item);
  });
  page.on('response', response => { if (response.status() >= 400) report.unexpectedHttp.push({ url: response.url(), status: response.status() }); });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  return page;
}

async function clickAction(page, action, root = page) { await root.locator(`[data-action="${action}"]`).click(); }
async function profileState(page) {
  return page.evaluate(key => ({ storage: localStorage.getItem(key), memory: JSON.stringify(window.__brawl.store.value), writes: window.__mapmakerProfileSetCalls }), CONFIG.profileKey);
}
async function assertProfileUnchanged(page, before, message) {
  const current = await profileState(page);
  assert.equal(current.storage, before.storage, `${message}: profile storage`);
  assert.equal(current.memory, before.memory, `${message}: profile memory`);
  assert.equal(current.writes, before.writes, `${message}: no additional profile-key setItem calls after boot`);
}
async function assertProfilesUnchanged(entries, message) {
  for (const [page, before] of entries) await assertProfileUnchanged(page, before, message);
}
async function mapProbe(page) {
  return page.evaluate(() => {
    const session = window.__brawl?.mapMaker;
    if (!session) return null;
    return {
      phase: session.phase, name: session.name,
      rows: session.draft?.rows ? [...session.draft.rows] : null,
      record: session.record ? { id: session.record.id, name: session.record.name, rows: [...session.record.rows] } : null,
      maps: session.archive?.maps?.map(record => ({ id: record.id, name: record.name, rows: [...record.rows] })) ?? null,
    };
  });
}
async function openMapMaker(page) {
  if (await page.locator('dialog.native-mapmaker').count()) return;
  if (!(await page.locator('[data-action="mapmaker"]').isVisible().catch(() => false))) await clickAction(page, 'menu');
  await clickAction(page, 'mapmaker');
  await page.waitForSelector('dialog.native-mapmaker');
}
async function createDraft(page, name) {
  await clickAction(page, 'mapmaker:new', page.locator('dialog.native-mapmaker'));
  await page.locator('#mapmaker-name').fill(name);
  await clickAction(page, 'mapmaker:confirm', page.locator('dialog.native-mapmaker'));
  await page.waitForFunction(() => window.__brawl?.mapMaker?.phase === 'edit' && window.__brawl.mapMaker.draft);
  await page.locator('canvas.mapmaker-canvas, .mapmaker-canvas canvas').first().waitFor({ state: 'visible' });
}
async function archiveStorage(page) { return page.evaluate(key => localStorage.getItem(key), CONFIG.archiveKey); }
async function dismissNotice(page) {
  const notice = page.locator('dialog.native-mapmaker .mapmaker-dialog');
  await notice.waitFor({ state: 'visible' });
  const close = notice.locator('[data-action="mapmaker:cancel-notice"], [data-action="close"], [data-action="ok"]').first();
  await close.waitFor({ state: 'visible' });
  await close.click();
  await notice.waitFor({ state: 'detached' });
}

try {
  const quotaPage = await createPage(); activePage = quotaPage;
  const quotaBefore = await profileState(quotaPage);
  await openMapMaker(quotaPage);
  await assertProfileUnchanged(quotaPage, quotaBefore, 'open Map Maker for quota fixture');
  await createDraft(quotaPage, 'Quota Fixture');
  const rowsBeforeFailure = (await mapProbe(quotaPage)).rows;
  await assertProfileUnchanged(quotaPage, quotaBefore, 'create quota fixture draft');
  assert.equal(await archiveStorage(quotaPage), null, 'the synthetic archive starts absent');
  await quotaPage.evaluate(key => {
    const original = Storage.prototype.setItem;
    window.__mapmakerRestoreSetItem = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function(candidate, value) {
      if (candidate === key) throw new DOMException('Synthetic archive quota fixture', 'QuotaExceededError');
      return original.call(this, candidate, value);
    };
  }, CONFIG.archiveKey);
  await clickAction(quotaPage, 'mapmaker:save');
  await quotaPage.locator('dialog.native-mapmaker .mapmaker-dialog').waitFor({ state: 'visible' });
  let quotaProbe = await mapProbe(quotaPage);
  assert.deepEqual(quotaProbe.rows, rowsBeforeFailure, 'failed save retains the current draft');
  assert.equal(quotaProbe.record, null, 'failed save does not mark a draft as saved');
  assert.equal(await archiveStorage(quotaPage), null, 'failed save leaves the archive absent');
  await assertProfileUnchanged(quotaPage, quotaBefore, 'quota failure');
  await quotaPage.evaluate(() => window.__mapmakerRestoreSetItem());
  await dismissNotice(quotaPage);
  await clickAction(quotaPage, 'mapmaker:save');
  await quotaPage.waitForFunction(() => window.__brawl?.mapMaker?.archive?.maps?.length === 1 && window.__brawl.mapMaker.record !== null);
  quotaProbe = await mapProbe(quotaPage);
  assert.deepEqual(quotaProbe.record.rows, rowsBeforeFailure, 'retry persists the retained draft');
  assert.equal(JSON.parse(await archiveStorage(quotaPage)).records.length, 1);
  await assertProfileUnchanged(quotaPage, quotaBefore, 'successful retry');
  const recordId = quotaProbe.maps[0].id;
  await clickAction(quotaPage, 'mapmaker:quit');
  await clickAction(quotaPage, `mapmaker:record-menu:${recordId}`);
  await clickAction(quotaPage, `mapmaker:rename:${recordId}`);
  await quotaPage.locator('#mapmaker-rename').fill('Renamed Fixture');
  await clickAction(quotaPage, 'mapmaker:rename-confirm');
  await quotaPage.waitForFunction(() => window.__brawl.mapMaker.archive.maps[0].name === 'Renamed Fixture');
  assert.deepEqual((await mapProbe(quotaPage)).maps[0].rows, rowsBeforeFailure);
  await clickAction(quotaPage, `mapmaker:record-menu:${recordId}`);
  await clickAction(quotaPage, `mapmaker:delete:${recordId}`);
  await quotaPage.evaluate(key => {
    const original = navigator.locks.request.bind(navigator.locks);
    window.__deleteGate = { reached: false, calls: 0, release: null };
    navigator.locks.request = async (...args) => {
      if (args[0] === key) { window.__deleteGate.calls++; window.__deleteGate.reached = true; await new Promise(resolve => window.__deleteGate.release = resolve); }
      return original(...args);
    };
  }, CONFIG.archiveKey);
  const yes = quotaPage.locator('[data-native-path="popup_generic/button_yes"]');
  await yes.click(); await quotaPage.waitForFunction(() => window.__deleteGate.reached);
  await yes.dispatchEvent('click');
  await quotaPage.evaluate(() => window.__deleteGate.release());
  await quotaPage.waitForFunction(() => window.__brawl.mapMaker.archive.maps.length === 0);
  assert.equal(await quotaPage.evaluate(() => window.__deleteGate.calls), 1, 'queued repeated confirmation cannot issue another archive deletion');
  assert.equal(await quotaPage.locator('.mapmaker-dialog').count(), 0);
  await assertProfileUnchanged(quotaPage, quotaBefore, 'rename and repeated delete confirmation');
  report.checks.push('Scoped archive quota failure keeps the draft; retry, native rename and repeated delete confirmation preserve profile state and avoid duplicate commits.');
  await quotaPage.close();

  const lockPage = await createPage({ delayArchiveLock: true }); activePage = lockPage;
  const lockBefore = await profileState(lockPage);
  await openMapMaker(lockPage);
  await assertProfileUnchanged(lockPage, lockBefore, 'open Map Maker for lock fixture');
  await createDraft(lockPage, 'Lock Fixture');
  const lockedDraftRows = (await mapProbe(lockPage)).rows;
  await assertProfileUnchanged(lockPage, lockBefore, 'create delayed-lock draft');
  await clickAction(lockPage, 'mapmaker:save');
  await lockPage.waitForFunction(() => window.__mapmakerArchiveLock?.reached === true);
  const busy = await lockPage.evaluate(() => {
    const save = document.querySelector('[data-action="mapmaker:save"]');
    const editor = document.querySelector('dialog.native-mapmaker');
    return !!save?.disabled || save?.getAttribute('aria-busy') === 'true' || editor?.getAttribute('aria-busy') === 'true';
  });
  if (busy) {
    const disabled = await lockPage.locator('[data-action^="mapmaker:"]').evaluateAll(nodes => nodes.every(node => {
      const action = node.getAttribute('data-action') ?? '';
      return !['mapmaker:save', 'mapmaker:quit', 'mapmaker:undo', 'mapmaker:redo', 'mapmaker:clear'].includes(action) || node.disabled || node.getAttribute('aria-disabled') === 'true';
    }));
    assert.equal(disabled, true, 'when the UI publishes busy state, save, quit and draft mutation controls are disabled');
  }
  await lockPage.locator('[data-action="mapmaker:save"]').dispatchEvent('click');
  await lockPage.evaluate(() => window.__mapmakerArchiveLock.release());
  await lockPage.waitForFunction(() => window.__brawl?.mapMaker?.archive?.maps?.length === 1 && window.__brawl.mapMaker.record !== null);
  const lockProbe = await mapProbe(lockPage);
  assert.equal(lockProbe.maps.length, 1, 'rapid Save clicks create exactly one archive record');
  assert.deepEqual(lockProbe.rows, lockedDraftRows, 'the in-memory draft survives the delayed save');
  assert.deepEqual(lockProbe.record.rows, lockedDraftRows, 'the saved record contains the captured draft');
  await assertProfileUnchanged(lockPage, lockBefore, 'delayed and repeated Save clicks');
  report.checks.push('Delayed archive-lock fixture holds the UI save, repeats Save, releases the lock and confirms one record plus the retained draft.');
  await lockPage.close();

  const shared = await browser.newContext({ viewport: { width: 1280, height: 720 } }); contexts.push(shared);
  const tabA = await createPage({ context: shared }), tabB = await createPage({ context: shared }); activePage = tabB;
  const beforeA = await profileState(tabA), beforeB = await profileState(tabB);
  await openMapMaker(tabA); await openMapMaker(tabB);
  assert.equal((await mapProbe(tabA)).maps.length, 0);
  assert.equal((await mapProbe(tabB)).maps.length, 0);
  await assertProfilesUnchanged([[tabA, beforeA], [tabB, beforeB]], 'both tabs opened the initial archive');
  await createDraft(tabA, 'Archive A');
  await createDraft(tabB, 'Stale B');
  await assertProfilesUnchanged([[tabA, beforeA], [tabB, beforeB]], 'both tabs created drafts');
  await clickAction(tabA, 'mapmaker:save');
  await tabA.waitForFunction(() => window.__brawl?.mapMaker?.archive?.maps?.length === 1);
  const savedA = await archiveStorage(tabA);
  const probeA = await mapProbe(tabA);
  assert.equal(probeA.maps[0].name, 'Archive A');
  await assertProfilesUnchanged([[tabA, beforeA], [tabB, beforeB]], 'tab A saved its local archive');

  const staleRows = (await mapProbe(tabB)).rows;
  await clickAction(tabB, 'mapmaker:save');
  await tabB.locator('dialog.native-mapmaker .mapmaker-dialog').waitFor({ state: 'visible' });
  const staleProbe = await mapProbe(tabB);
  assert.deepEqual(staleProbe.rows, staleRows, 'stale-save rejection retains tab B draft');
  assert.equal(staleProbe.record, null, 'stale-save rejection leaves tab B unsaved');
  assert.equal(await archiveStorage(tabB), savedA, 'stale tab cannot overwrite tab A archive');
  await assertProfilesUnchanged([[tabA, beforeA], [tabB, beforeB]], 'stale tab save was rejected');
  await dismissNotice(tabB);
  await tabB.reload();
  await tabB.waitForSelector('.native-home');
  await assertProfileUnchanged(tabB, beforeB, 'tab B reload');
  await openMapMaker(tabB);
  const reloaded = await mapProbe(tabB);
  assert.equal(reloaded.maps.length, 1, 'reloading stale tab reacquires the archive');
  assert.equal(reloaded.maps[0].name, 'Archive A', 'reload reads tab A committed record');
  await assertProfilesUnchanged([[tabA, beforeA], [tabB, beforeB]], 'archive reacquired after reload');
  report.checks.push('Two same-context tabs read the same empty snapshot; tab B stale save is rejected, tab A data stays intact, and reloading B reacquires it.');

  assert.deepEqual(report.errors, [], 'no page errors');
  assert.deepEqual(report.failedRequests, [], 'no failed requests');
  assert.deepEqual(report.unexpectedHttp, [], 'no HTTP failures');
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
