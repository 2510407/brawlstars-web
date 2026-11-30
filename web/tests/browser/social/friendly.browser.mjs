import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/friendly',
  timeout: 60000,
  profileKey: 'brawlstars.dev.profile.v1',
};
const GAME = JSON.parse(await readFile(fileURLToPath(new URL('../../../public/assets/game-data.json', import.meta.url)), 'utf8'));
const gemMap = GAME.maps.find(map => map.GameModeVariation === 'GemGrab');
const showdownMap = GAME.maps.find(map => map.GameModeVariation === 'Showdown');
const ballMap = GAME.maps.find(map => map.GameModeVariation === 'BrawlBall');
const alternateBrawler = GAME.roster.find(brawler => brawler.id !== 'shelly');
assert.ok(gemMap && showdownMap && ballMap && alternateBrawler, 'friendly fixtures exist in the checked-in game catalogue');

const report = {
  status: 'running', url: CONFIG.url, nativeAndroidComparison: 'unrun',
  browserRun: true,
  fixture: { version: 1, selected: 'shelly', mode: 'GemGrab', arena: gemMap.Name, trophies: { shelly: 10 }, wins: 0 },
  checks: [], errors: [], failedRequests: [], expectedAudioAborts: [], unexpectedHttp: [], expectedHttp: [], screenshots: [],
  runtimeContract: {
    root: 'section.native-friendly',
    screen: 'document.body.dataset.screen === friendly while room is shown',
    probeShape: '{ arenaName, brawlerId, difficulty }',
    graph: '/assets/native/friendly/ui.json',
    slots: 'Native paths under gameroom_party_mode/ftvst_member_ or survi_member_, filtered by /member_\\d+$/',
  },
};
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const contexts = [];
const pages = [];
const touchPages = new WeakSet();
const expected503 = new Set();

function profileFixture() {
  return {
    version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: gemMap.Name, difficulty: 'Normal',
    trophies: { shelly: 10 }, wins: 0, played: 0, sound: true, music: true, volume: 0.35, history: [],
    favorite: 'shelly', statistics: { highestTrophies: 10, wins3v3: 0, winsShowdown: 0 },
  };
}

async function createPage({ width = 1280, height = 720, touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  contexts.push(context);
  await context.addInitScript(({ key, fixture }) => localStorage.setItem(key, JSON.stringify(fixture)), { key: CONFIG.profileKey, fixture: profileFixture() });
  const page = await context.newPage();
  pages.push(page);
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
    const item = { url: response.url(), status: response.status() };
    const pathname = new URL(response.url()).pathname;
    (response.status() === 503 && expected503.has(pathname) ? report.expectedHttp : report.unexpectedHttp).push(item);
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  return page;
}

async function clickAction(page, selector) {
  return clickTarget(page, page.locator(selector));
}
async function clickTarget(page, target) {
  if (touchPages.has(page)) await target.tap();
  else await target.click();
}
async function profileState(page) {
  return page.evaluate(key => ({ storage: localStorage.getItem(key), memory: JSON.stringify(window.__brawl.store.value) }), CONFIG.profileKey);
}
async function assertProfileUnchanged(page, before, message) { assert.deepEqual(await profileState(page), before, message); }
async function friendlyProbe(page) {
  return page.evaluate(() => {
    const value = window.__brawl?.friendly;
    return value == null ? null : JSON.parse(JSON.stringify(value));
  });
}
async function openFriendly(page) {
  if (await page.locator('section.native-friendly').count()) return page.locator('section.native-friendly');
  if (await page.locator('[data-action="friendly"]').count() === 0) await clickAction(page, '[data-action="menu"]');
  await clickAction(page, '[data-action="friendly"]');
  await page.waitForSelector('section.native-friendly,dialog.native-notice');
  if (!(await page.locator('section.native-friendly').count())) throw new Error('Friendly entry opened its native load notice instead of the room');
  return page.locator('section.native-friendly');
}
async function assertSlots(room, count) {
  const prefix = count === 10 ? 'survi' : 'ftvst';
  const selector = `[data-native-path^="gameroom_party_mode/${prefix}_member_"]`;
  await room.locator(selector).first().waitFor({ state: 'attached' });
  const slots = await room.locator(selector).evaluateAll(nodes => nodes
    .map(node => node.getAttribute('data-native-path') ?? '')
    .filter(nativePath => /member_\d+$/.test(nativePath)));
  assert.equal(slots.length, count, `${prefix} friendly room renders ${count} native player slots`);
}
async function chooseFriendlyBrawler(page, trigger, id) {
  await clickAction(page, trigger);
  await page.waitForSelector('.native-collection');
  await clickAction(page, `.native-collection [data-action="inspect-brawler"][data-value="${id}"]`);
  await page.waitForSelector('.native-brawler-detail');
  await clickAction(page, '.native-brawler-detail [data-action="select-current"]');
  await page.waitForFunction(() => document.body.dataset.screen === 'friendly');
  const room = page.locator('section.native-friendly');
  assert.equal((await friendlyProbe(page)).brawlerId, id, 'friendly brawler setter updates only the room selection');
  return room;
}
async function tryFriendlyBrawler(page, trigger, id) {
  await clickAction(page, trigger);
  await page.waitForSelector('.native-collection');
  await clickAction(page, `.native-collection [data-action="inspect-brawler"][data-value="${id}"]`);
  await page.waitForSelector('.native-brawler-detail');
  await clickAction(page, '.native-brawler-detail [data-action="try-current"]');
  await page.waitForFunction(() => window.__brawl?.screen === 'match' && window.__brawl?.match);
  assert.equal(await page.evaluate(() => window.__brawl.match.player.brawler.id), id, 'Try launches the inspected friendly brawler');
  assert.equal(await page.evaluate(() => window.__brawl.match.ranked), false, 'Try keeps a friendly match unranked');
  assert.equal((await friendlyProbe(page)).brawlerId, id, 'Try updates the retained friendly room selection');
  await page.waitForFunction(() => document.body.dataset.screen === 'match');
  await clickAction(page, '[data-action="pause"]');
  await clickAction(page, 'dialog [data-action="exit"]');
  await page.waitForFunction(() => document.body.dataset.screen === 'friendly');
  assert.equal((await friendlyProbe(page)).brawlerId, id, 'pause EXIT preserves the brawler selected through Try');
  return page.locator('section.native-friendly');
}
async function chooseFriendlyMap(page, map) {
  await clickAction(page, 'section.native-friendly [data-action="friendly-maps"]');
  await page.waitForSelector('.native-events');
  const options = page.locator('.native-events [data-action="event"]');
  const index = await options.evaluateAll((nodes, mapName) => nodes.findIndex(node => node.getAttribute('data-value') === mapName), map.Name);
  assert.notEqual(index, -1, `friendly map selector contains ${map.Name}`);
  assert.equal(await options.nth(index).getAttribute('data-locked'), 'false', 'friendly map selection bypasses trophy milestones');
  await clickTarget(page, options.nth(index));
  await page.waitForFunction(() => document.body.dataset.screen === 'friendly');
  const room = page.locator('section.native-friendly');
  assert.equal((await friendlyProbe(page)).arenaName, map.Name, 'friendly map setter updates only the room selection');
  return room;
}
async function leaveFriendly(page) {
  await clickAction(page, 'section.native-friendly [data-action="friendly-leave"]');
  await page.waitForFunction(() => document.body.dataset.screen === 'lobby');
}
async function finishFriendlyForTest(page) {
  await page.waitForFunction(() => window.__brawl?.screen === 'match' && window.__brawl?.match);
  await page.waitForFunction(() => document.body.dataset.screen === 'match');
  return page.evaluate(() => {
    const app = window.__brawl;
    if (!window.__friendlyCompleteSpyInstalled) {
      const complete = app.store.complete.bind(app.store);
      window.__friendlyCompleteCalls = 0;
      app.store.complete = (...args) => {
        window.__friendlyCompleteCalls++;
        return complete(...args);
      };
      window.__friendlyCompleteSpyInstalled = true;
    }
    const match = app.match;
    if (typeof match.finish !== 'function') throw new Error('DEV result fixture cannot finish the local match');
    match.finish(match.player.team, true, 1);
    return structuredClone(match.result);
  });
}
async function assertFriendlyResultHasNoRankedFields(page, label) {
  const result = page.locator('.native-results');
  assert.equal(await result.locator('[data-native-path$="/progress_txt"]').count(), 0, `${label}: no native progress text`);
  assert.equal(await result.locator('[data-native-path*="/score_container"]').count(), 0, `${label}: no ranked score container`);
  assert.equal(await result.locator('[data-native-path$="/rank_trophies"]').count(), 0, `${label}: no rank trophy panel`);
}
async function retryFriendlyFromNotice(page) {
  await page.waitForSelector('dialog.native-notice');
  assert.match(await page.locator('dialog.native-notice').innerText(), /COULD NOT LOAD/i);
  await clickAction(page, 'dialog.native-notice [data-native-path="popup_generic/button_ok"]');
  await page.waitForSelector('dialog.native-notice', { state: 'detached' });
  await openFriendly(page);
}
async function gateNextNativeGraph(page) {
  let reached;
  let release;
  const reachedRequest = new Promise(resolve => { reached = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/native/friendly/ui.json', async route => {
    const pathname = new URL(route.request().url()).pathname;
    reached(pathname);
    await gate;
    await route.continue();
  }, { times: 1 });
  return { reachedRequest, release };
}

let activePage = null;
try {
  const desktop = await createPage(); activePage = desktop;
  const profileBefore = await profileState(desktop);
  let room = await openFriendly(desktop);
  assert.ok(await friendlyProbe(desktop), 'DEV friendly probe exposes the current friendly room');
  await assertSlots(room, 6);
  await desktop.screenshot({ path: path.join(CONFIG.output, 'friendly-room-desktop.png') });
  report.screenshots.push('friendly-room-desktop.png');

  room = await chooseFriendlyBrawler(desktop, '[data-native-path="mainscreen_hud_left/button_navi_brawlers"]', alternateBrawler.id);
  room = await chooseFriendlyBrawler(desktop, '[data-native-path="gameroom_party_mode/ftvst_member_1/image_ph"]', 'shelly');
  await assertSlots(room, 6);
  room = await tryFriendlyBrawler(desktop, '[data-native-path="mainscreen_hud_left/button_navi_brawlers"]', alternateBrawler.id);
  await assertProfileUnchanged(desktop, profileBefore, 'friendly Try, pause EXIT and retained room choice leave profile memory and localStorage unchanged');
  room = await chooseFriendlyBrawler(desktop, '[data-native-path="gameroom_party_mode/ftvst_member_1/image_ph"]', 'shelly');
  assert.equal((await friendlyProbe(desktop)).brawlerId, 'shelly', 'Shelly is restored before the Brawl Ball flows');
  room = await chooseFriendlyMap(desktop, showdownMap);
  await assertSlots(room, 10);
  room = await chooseFriendlyMap(desktop, ballMap);
  await assertSlots(room, 6);
  assert.equal(await desktop.locator('dialog.native-trophies,.native-trophy-notice').count(), 0, 'Brawl Ball friendly map selection does not open Trophy Road or a milestone notice');
  await assertProfileUnchanged(desktop, profileBefore, 'friendly room, brawler and map choices leave the saved profile byte-for-byte unchanged');
  report.checks.push('Desktop room shows native team and Showdown slot counts; sidebar and portrait selection work; inspected-brawler Try launches the chosen friendly brawler unranked and pause EXIT retains that choice; Shelly is restored before Brawl Ball; map choices bypass milestones.');

  await clickAction(desktop, 'section.native-friendly [data-action="friendly-play"]');
  await desktop.waitForFunction(() => window.__brawl?.screen === 'match' && window.__brawl?.match);
  assert.equal(await desktop.evaluate(() => window.__brawl.match.mode), 'BrawlBall');
  assert.equal(await desktop.evaluate(() => window.__brawl.match.ranked), false, 'friendly match is unranked');
  assert.equal(await desktop.evaluate(() => window.__brawl.match.player.brawler.id), 'shelly');
  await desktop.waitForFunction(() => document.body.dataset.screen === 'match');
  await clickAction(desktop, '[data-action="pause"]');
  await clickAction(desktop, 'dialog [data-action="exit"]');
  await desktop.waitForFunction(() => document.body.dataset.screen === 'friendly');
  assert.ok(await friendlyProbe(desktop), 'EXIT from a friendly match returns to its room');
  await assertProfileUnchanged(desktop, profileBefore, 'friendly pause EXIT does not mutate saved profile');
  report.checks.push('Friendly Brawl Ball starts locally with the chosen brawler, stays unranked, and pause EXIT returns to the room.');

  await clickAction(desktop, 'section.native-friendly [data-action="friendly-play"]');
  const result = await finishFriendlyForTest(desktop);
  await desktop.waitForSelector('section.native-results');
  assert.equal(result?.ranked, false);
  assert.equal(result?.trophyChange, 0);
  assert.equal(await desktop.locator('.native-results').getAttribute('data-stage'), 'team');
  await assertFriendlyResultHasNoRankedFields(desktop, 'team result');
  assert.equal(await desktop.evaluate(() => window.__friendlyCompleteCalls), 0, 'friendly result skips ProfileStore.complete');
  await assertProfileUnchanged(desktop, profileBefore, 'friendly result completion leaves profile memory and localStorage unchanged');

  await clickAction(desktop, '.native-results [data-native-path="battle_end_bottom_right/ok_button"]');
  await desktop.waitForFunction(() => document.querySelector('.native-results')?.getAttribute('data-stage') === 'player');
  await assertFriendlyResultHasNoRankedFields(desktop, 'player result after CONTINUE');
  await assertProfileUnchanged(desktop, profileBefore, 'CONTINUE to player result leaves profile memory and localStorage unchanged');
  await clickAction(desktop, '.native-results [data-native-path="battle_end_bottom_right/ok_button"]');
  await desktop.waitForFunction(() => document.body.dataset.screen === 'friendly');
  assert.ok(await friendlyProbe(desktop), 'native OK returns to the retained friendly room');
  await assertProfileUnchanged(desktop, profileBefore, 'native OK returns to the room without profile changes');

  await clickAction(desktop, 'section.native-friendly [data-action="friendly-play"]');
  const secondResult = await finishFriendlyForTest(desktop);
  await desktop.waitForSelector('.native-results[data-stage="team"]');
  assert.equal(secondResult?.ranked, false);
  assert.equal(secondResult?.trophyChange, 0);
  await assertFriendlyResultHasNoRankedFields(desktop, 'second result before PLAY AGAIN');
  await assertProfileUnchanged(desktop, profileBefore, 'second friendly result leaves profile memory and localStorage unchanged');
  await clickAction(desktop, '.native-results [data-native-path="battle_end_bottom_right/play_again_button/button_playagain"]');
  await desktop.waitForFunction(() => window.__brawl?.screen === 'match' && window.__brawl?.match);
  assert.equal(await desktop.evaluate(() => window.__brawl.match.ranked), false, 'PLAY AGAIN starts another unranked friendly match');
  assert.equal(await desktop.evaluate(() => window.__brawl.match.mode), 'BrawlBall');
  assert.ok(await friendlyProbe(desktop), 'PLAY AGAIN retains the friendly room plan');
  await assertProfileUnchanged(desktop, profileBefore, 'PLAY AGAIN leaves profile memory and localStorage unchanged');
  assert.equal(await desktop.evaluate(() => window.__friendlyCompleteCalls), 0, 'all friendly completions skip ProfileStore.complete');
  report.checks.push('DEV result fixture captures ranked=false and zero trophies; ranked result fields remain absent before and after CONTINUE; native OK returns to Friendly; a second result PLAY AGAIN resumes an unranked friendly match.');
  await desktop.close();

  const touch = await createPage({ width: 844, height: 390, touch: true }); activePage = touch;
  const touchBefore = await profileState(touch);
  room = await openFriendly(touch);
  await assertSlots(room, 6);
  assert.equal(await touch.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  await touch.screenshot({ path: path.join(CONFIG.output, 'friendly-room-touch-844x390.png') });
  report.screenshots.push('friendly-room-touch-844x390.png');
  await assertProfileUnchanged(touch, touchBefore, 'touch friendly entry does not mutate saved profile');
  await leaveFriendly(touch);
  await assertProfileUnchanged(touch, touchBefore, 'friendly-leave returns to the lobby without saving room settings');
  report.checks.push('Touch 844x390 opens the six-slot room and friendly-leave returns to body.dataset.screen=lobby without profile writes.');
  await touch.close();

  const retry = await createPage(); activePage = retry;
  const retryBefore = await profileState(retry);
  const friendlyGraph = '/assets/native/friendly/ui.json';
  await retry.route(`**${friendlyGraph}`, async route => {
    expected503.add(friendlyGraph);
    await route.fulfill({ status: 503, body: 'Injected friendly source failure', headers: { 'cache-control': 'no-store' } });
  }, { times: 1 });
  await clickAction(retry, '[data-action="menu"]');
  await clickAction(retry, '[data-action="friendly"]');
  await retry.waitForSelector('dialog.native-notice');
  await retryFriendlyFromNotice(retry);
  assert.equal(await retry.locator('section.native-friendly').count(), 1, 'retry opens friendly after the scoped source graph recovers');
  await assertProfileUnchanged(retry, retryBefore, 'friendly graph 503 and retry leave profile storage unchanged');
  await retry.close();
  assert.equal(report.expectedHttp.length, 1, 'exactly one scoped native source 503 was observed');
  report.checks.push('A single lazy native source graph 503 shows the load notice; retry opens the friendly room without profile writes.');

  const pending = await createPage(); activePage = pending;
  const pendingBefore = await profileState(pending);
  const gate = await gateNextNativeGraph(pending);
  await clickAction(pending, '[data-action="menu"]');
  await clickAction(pending, '[data-action="friendly"]');
  const pendingPath = await gate.reachedRequest;
  assert.equal(pendingPath, '/assets/native/friendly/ui.json', 'friendly entry waits for its own source graph');
  await clickAction(pending, '.asset-loading [data-action="cancel-load"]');
  await pending.waitForFunction(() => !document.querySelector('.asset-loading'));
  const friendlyResponse = pending.waitForResponse(response => new URL(response.url()).pathname === pendingPath && response.status() === 200);
  gate.release();
  await friendlyResponse;
  await pending.waitForFunction(() => window.__brawl?.assets?.friendly !== null);
  await pending.waitForFunction(() => document.body.dataset.screen === 'lobby');
  assert.equal(await pending.locator('section.native-friendly,dialog.native-notice').count(), 0, 'cancelled friendly loading cannot reopen the room or notice');
  await assertProfileUnchanged(pending, pendingBefore, 'cancelling friendly graph loading leaves profile storage unchanged');
  await pending.close();
  report.checks.push('The loading BACK action cancels the pending friendly source; a late response cannot open the room or notice.');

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
