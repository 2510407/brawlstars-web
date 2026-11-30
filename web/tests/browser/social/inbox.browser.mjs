import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const baseUrl = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/inbox';
const GRAPH = '/assets/native/inbox/ui.json';
const GRAPH_SHA256 = '6986707d392725f804145113ab88f112e41759db824939d25bfd1ebd7e2803df';
const PROFILE_KEY = 'brawlstars.dev.profile.v1';
const ENTRY = '.native-nav-menu [data-action="navigation-unavailable:inbox"]';
const BUTTON = 'mainscreen_hud_right/hamburger_menu/ani_inbox/button_inbox';
const BACK = 'dialog.native-inbox [data-native-path="screen_header/button_back"]';
const HIDDEN = [
  'inbox_popup/empty_txt', 'inbox_popup/scroll_area', 'inbox_popup/list_title_txt',
  'inbox_popup/popup/close_button', 'inbox_popup/popup/back_button', 'inbox_popup/popup/title_txt',
  'inbox_popup/tab_0/ticker', 'inbox_popup/tab_1/ticker',
];
const texts = JSON.parse(await readFile(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const labels = { title: texts.TID_INBOX_TITLE, tab0: texts.TID_INBOX_TAB_0, tab1: texts.TID_INBOX_TAB_1, button: texts.TID_BUTTON_INBOX, empty: texts.TID_INBOX_NO_ENTRIES };
for (const [key, value] of Object.entries({ TID_INBOX_TITLE: labels.title, TID_INBOX_TAB_0: labels.tab0, TID_INBOX_TAB_1: labels.tab1, TID_BUTTON_INBOX: labels.button, TID_INBOX_NO_ENTRIES: labels.empty })) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Published inbox localization is missing: ${key}`);
}
const profile = { version: 1, name: 'Synthetic Player', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: { shelly: 123 }, wins: 7, played: 9, sound: false, music: false, volume: 0.35, history: [] };
const report = {
  status: 'running', baseUrl, nativeAndroidComparison: 'unrun',
  contract: 'Unavailable inbox shell. Common screen_header supplies Back and Home; the inner popup title and buttons stay hidden. No messages, active tab, or account service is synthesized.',
  graph: { path: GRAPH, sha256: GRAPH_SHA256 }, source: { root: 'inbox_popup', exportId: 33347, header: 'screen_header' },
  fixtures: ['Minimal synthetic local profile'],
  limits: ['Requires an already running app at BRAWL_URL; this script does not start a server or build.', 'Compiled runs record the SHA-256 of /assets/index-*.js. Development runs record the module path only.', 'No internal application probe and no Android comparison.'],
  cases: [], errors: [], failedRequests: [], expectedMediaAborts: [], unexpectedHttp: [], expected503: [], bundle: null,
};
const normalize = value => (value ?? '').replace(/\s+/g, ' ').trim();
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const releaseGates = [];

async function fresh({ width, height, touch = false, graphMode = 'normal' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: PROFILE_KEY, value: profile });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => {
    const item = { url: request.url(), error: request.failure()?.errorText, resourceType: request.resourceType() };
    (item.error === 'net::ERR_ABORTED' && item.resourceType === 'media' && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(new URL(item.url).pathname) ? report.expectedMediaAborts : report.failedRequests).push(item);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() };
    (graphMode === '503-once' && response.status() === 503 && new URL(response.url()).pathname === GRAPH ? report.expected503 : report.unexpectedHttp).push(item);
  });
  let graphSeen = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === GRAPH) graphSeen++; });
  let release = () => {};
  let armed = Promise.resolve();
  if (graphMode === '503-once') {
    let failed = false;
    await page.route(`**${GRAPH}`, async route => {
      if (!failed) { failed = true; await route.fulfill({ status: 503, body: 'Synthetic targeted 503', headers: { 'cache-control': 'no-store' } }); }
      else await route.continue();
    });
  } else if (graphMode === 'bad-hash-once') {
    let corrupted = false;
    await page.route(`**${GRAPH}`, async route => {
      if (!corrupted) {
        corrupted = true;
        const response = await route.fetch();
        await route.fulfill({ response, body: `${await response.text()} ` });
      } else await route.continue();
    });
  } else if (graphMode === 'delay-once') {
    let settle;
    const gate = new Promise(resolve => { settle = resolve; });
    let settled = false;
    release = () => { if (!settled) { settled = true; settle(); } };
    releaseGates.push(release);
    let markArmed;
    armed = new Promise(resolve => { markArmed = resolve; });
    let held = false;
    await page.route(`**${GRAPH}`, async route => {
      if (!held) { held = true; markArmed(); await gate; }
      await route.continue();
    });
  }
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.native-home');
  const entry = await page.locator('script[type="module"][src^="/assets/index-"],script[type="module"][src^="/src/main.ts"]').getAttribute('src');
  assert.ok(entry, 'app module entry is present');
  if (entry.startsWith('/assets/index-')) {
    const sha256 = createHash('sha256').update(await (await page.request.get(new URL(entry, baseUrl).href)).body()).digest('hex');
    if (report.bundle?.sha256) assert.equal(report.bundle.sha256, sha256, 'compiled index hash is stable across isolated contexts');
    report.bundle = { path: entry, sha256, kind: 'compiled' };
  } else if (!report.bundle) report.bundle = { path: entry, kind: 'development' };
  const storageBefore = await storageSnapshot(page);
  const act = async selector => {
    const node = page.locator(selector).last();
    if (touch) await node.tap(); else await node.click();
  };
  return { context, page, act, touch, storageBefore, release, armed, graphCount: () => graphSeen };
}

async function storageSnapshot(page) {
  return page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])));
}
async function assertPublishedGraph(response) {
  const body = Buffer.from(await response.body());
  assert.equal(createHash('sha256').update(body).digest('hex'), GRAPH_SHA256, 'published inbox graph');
  const payload = JSON.parse(body.toString('utf8'));
  assert.equal(payload?.exports?.inbox_popup, 33347, 'source export inbox_popup is 33347');
}
async function openMenu(env) {
  if (await env.page.locator('.native-nav-menu').count()) return;
  await env.act('[data-action="menu"]');
  await env.page.waitForSelector('.native-nav-menu');
}
async function openInbox(env, { expectGraph = false } = {}) {
  await openMenu(env);
  const entry = env.page.locator(ENTRY);
  await entry.waitFor();
  assert.equal(await entry.getAttribute('data-native-path'), BUTTON, 'real lobby hamburger inbox control');
  assert.equal(normalize(await entry.textContent()), labels.button, 'real inbox menu label');
  const graph = expectGraph ? env.page.waitForResponse(response => new URL(response.url()).pathname === GRAPH && response.ok()) : null;
  await env.act(ENTRY);
  if (graph) await assertPublishedGraph(await graph);
  await env.page.waitForSelector('dialog.native-inbox');
  await assertShell(env.page);
}
async function assertShell(page) {
  const dialog = page.locator('dialog.native-inbox');
  await dialog.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-native-path') === 'screen_header/button_back');
  assert.equal(await dialog.getAttribute('aria-label'), 'Inbox');
  assert.equal(await dialog.locator('[data-native-path="inbox_popup"]').count(), 1, 'source inbox_popup root');
  assert.equal(await dialog.locator('[data-native-path="screen_header"]').count(), 1, 'separate screen_header layer');
  assert.equal(normalize(await dialog.locator('[data-native-path="screen_header/title_txt"]').textContent()), labels.title);
  assert.equal(normalize(await dialog.locator('[data-native-path="inbox_popup/tab_0/bg/txt"]').textContent()), labels.tab0);
  assert.equal(normalize(await dialog.locator('[data-native-path="inbox_popup/tab_1/bg/txt"]').textContent()), labels.tab1);
  assert.equal(normalize(await dialog.locator('.inbox-status').textContent()), 'Inbox is unavailable.');
  assert.equal((await dialog.textContent()).includes(labels.empty), false, 'unknown collection does not show the empty-account label');
  for (const nativePath of HIDDEN) assert.equal(await dialog.locator(`[data-native-path="${nativePath}"]`).count(), 0, `${nativePath} stays hidden`);
  for (const tab of ['inbox_popup/tab_0', 'inbox_popup/tab_1']) {
    const node = dialog.locator(`[data-native-path="${tab}"]`);
    assert.equal(await node.getAttribute('aria-disabled'), 'true', `${tab} is not an active tab`);
    assert.equal(await node.getAttribute('data-action'), null, `${tab} is not interactive`);
  }
  assert.equal(await dialog.locator('.inbox-art [data-action]').count(), 0, 'inbox artwork exposes no actions');
  assert.equal(await dialog.locator('[data-native-path^="inbox_entry"],[data-native-path^="inbox_friend"],[data-native-path^="inbox_scid"]').count(), 0, 'no message or account entry is rendered');
  const actions = await dialog.locator('[data-action]').evaluateAll(nodes => nodes.map(node => [node.getAttribute('data-native-path'), node.getAttribute('data-action')]));
  assert.deepEqual(actions, [
    ['screen_header/button_back', 'close'],
    ['screen_header/button_home', 'lobby'],
  ]);
  assert.equal(await dialog.locator('[data-action="inbox:close"]').count(), 0);
}
async function resizeInbox(page, width, height) {
  const previous = await page.locator('dialog.native-inbox .inbox-art .native-scene').getAttribute('viewBox');
  await page.setViewportSize({ width, height });
  await page.waitForFunction(old => {
    const scene = document.querySelector('dialog.native-inbox .inbox-art .native-scene');
    return !!scene?.getAttribute('viewBox') && scene.getAttribute('viewBox') !== old
      && document.activeElement?.getAttribute('data-native-path') === 'screen_header/button_back';
  }, previous);
  await assertShell(page);
}
async function assertMenuFocus(page) {
  await page.waitForSelector('dialog.native-inbox', { state: 'detached' });
  await page.waitForSelector('dialog.native-nav-menu');
  await page.waitForSelector(ENTRY);
  await page.waitForFunction(action => document.activeElement?.getAttribute('data-action') === action, 'navigation-unavailable:inbox');
  assert.equal(await page.locator('dialog.native-notice').count(), 0, 'closing the shell does not leave a notice');
}
async function retryFromNotice(env) {
  const notice = env.page.locator('dialog.native-notice');
  await notice.waitFor();
  assert.match(await notice.textContent(), /COULD NOT LOAD/i);
  assert.doesNotMatch(await notice.textContent(), /not available in this client yet/i, 'load failure is not the old unavailable notice');
  const retry = notice.locator('[data-native-path="popup_generic/button_yes"]');
  assert.equal(await retry.getAttribute('data-action'), 'inbox');
  assert.match(normalize(await notice.locator('[data-native-path="popup_generic/button_yes/txt"]').textContent()), /^RETRY$/);
  const graph = env.page.waitForResponse(response => new URL(response.url()).pathname === GRAPH && response.ok());
  await env.act('dialog.native-notice [data-action="inbox"]');
  await assertPublishedGraph(await graph);
  await env.page.waitForSelector('dialog.native-notice', { state: 'detached' });
  await env.page.waitForSelector('dialog.native-inbox');
  await assertShell(env.page);
  await env.act(BACK);
  await env.page.waitForSelector('dialog.native-inbox', { state: 'detached' });
  assert.equal(await env.page.locator('dialog.native-notice').count(), 0);
  assert.equal(await env.page.locator('.native-home').count(), 1);
}
async function finish(env, label) {
  assert.equal(await storageSnapshot(env.page), env.storageBefore, label);
  await env.page.waitForLoadState('networkidle');
  await env.context.close();
}
async function cancelPending(env, how) {
  await openMenu(env);
  await env.act(ENTRY);
  await env.armed;
  await env.page.waitForSelector('.asset-loading');
  if (how === 'escape') await env.page.keyboard.press('Escape');
  else {
    assert.equal(await env.page.locator('.asset-loading [data-action="cancel-load"]').count(), 1, 'pending inbox load exposes Back');
    await env.act('.asset-loading [data-action="cancel-load"]');
  }
  await env.page.waitForSelector('.asset-loading', { state: 'detached' });
  await env.page.waitForFunction(action => document.activeElement?.getAttribute('data-action') === action, 'navigation-unavailable:inbox');
  const done = env.page.waitForResponse(response => new URL(response.url()).pathname === GRAPH);
  env.release();
  const response = await done;
  assert.equal(response.ok(), true, 'the delayed inbox graph still completes');
  await env.page.waitForLoadState('networkidle');
  await env.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await env.page.locator('dialog.native-inbox').count(), 0, 'cancelled inbox loading cannot open the popup');
  assert.equal(await env.page.locator('dialog.native-notice').count(), 0, 'cancelled inbox loading cannot open the failure notice');
  assert.equal(await env.page.locator('dialog.native-nav-menu').count(), 1, 'cancellation stays on the lobby menu');
  assert.equal(await env.page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'navigation-unavailable:inbox', 'cancellation returns focus to the menu entry');
  assert.equal(await env.page.locator('.native-home').count(), 1);
  await openInbox(env);
  await env.act(BACK);
  await assertMenuFocus(env.page);
}

try {
  {
    const env = await fresh({ width: 1280, height: 720 });
    await openInbox(env, { expectGraph: true });
    await resizeInbox(env.page, 844, 390);
    await resizeInbox(env.page, 1280, 720);
    await env.page.keyboard.press('Enter');
    await assertMenuFocus(env.page);
    await openInbox(env);
    await env.page.keyboard.press('Space');
    await assertMenuFocus(env.page);
    await openInbox(env);
    await env.act(BACK);
    await assertMenuFocus(env.page);
    await openInbox(env);
    await env.page.keyboard.press('Escape');
    await assertMenuFocus(env.page);
    await finish(env, 'desktop inbox entry, resize, and close leave profile localStorage unchanged');
    report.cases.push({ name: 'desktop 1280x720 menu / unavailable shell / resize / focus / keyboard and pointer close', result: 'passed' });
  }

  {
    const env = await fresh({ width: 844, height: 390, touch: true });
    await openInbox(env, { expectGraph: true });
    assert.equal(await env.page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    await env.act(BACK);
    await assertMenuFocus(env.page);
    await finish(env, 'touch inbox entry and close leave profile localStorage unchanged');
    report.cases.push({ name: 'touch 844x390 menu / unavailable shell / pointer close', result: 'passed' });
  }

  for (const mode of ['503-once', 'bad-hash-once']) {
    const env = await fresh({ width: 1280, height: 720, graphMode: mode });
    await openMenu(env);
    await env.act(ENTRY);
    await retryFromNotice(env);
    assert.ok(env.graphCount() >= 2, 'retry refetches the inbox graph');
    await finish(env, `${mode} and retry leave profile localStorage unchanged`);
    report.cases.push({ name: `${mode} then RETRY action inbox`, result: 'passed', graphRequests: env.graphCount() });
  }

  for (const how of ['escape', 'back']) {
    const env = await fresh({ width: 1280, height: 720, graphMode: 'delay-once' });
    await cancelPending(env, how);
    await finish(env, `${how} during inbox loading leaves profile localStorage unchanged`);
    report.cases.push({ name: `delayed graph / ${how} cancels pending inbox`, result: 'passed' });
  }

  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedRequests, []);
  assert.deepEqual(report.unexpectedHttp, []);
  assert.equal(report.expected503.length, 1);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  for (const release of releaseGates) release();
  const page = browser.contexts().flatMap(context => context.pages()).find(candidate => !candidate.isClosed());
  if (page) {
    const saved = await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).then(() => true).catch(() => false);
    if (saved) report.failureScreenshot = 'failure.png';
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
