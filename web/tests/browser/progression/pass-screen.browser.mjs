import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = {
  url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173',
  output: process.env.BRAWL_OUTPUT ?? 'test-results/pass-screen',
  timeout: 60000,
  profile: 'brawlstars.dev.profile.v1',
};
const GRAPH_URL = '/assets/native/vault_pass_screen/ui.json';
const EXPECTED_GRAPH_SHA256 = 'f88fbad292c38f4767e89cae9b1ff3a72337b4685fd444fafcf409fc53cf8cd6';
const graphBytes = await readFile(new URL('../../../public/assets/native/vault_pass_screen/ui.json', import.meta.url));
const graph = JSON.parse(graphBytes.toString('utf8'));
assert.equal(createHash('sha256').update(graphBytes).digest('hex'), EXPECTED_GRAPH_SHA256, 'published Vault Pass graph identity');
assert.deepEqual({
  center: graph.exports.vault_pass_center,
  hud: graph.exports.vault_pass_hud_left,
  header: graph.exports.vault_pass_screen_header,
}, { center: 3314, hud: 3816, header: 3738 }, 'published scene root identities');
const spritePaths = new Set(Object.values(graph.sprites).flatMap(sprite => sprite.tiles ?? [sprite]).map(sprite => sprite.path));
const report = {
  status: 'running', url: CONFIG.url, graph: GRAPH_URL, graphSha256: EXPECTED_GRAPH_SHA256,
  checks: [], errors: [], failedRequests: [], unexpectedHttp: [], expectedHttp: [], expectedAudioAborts: [],
  screenshots: [], browserRun: true, nativeAndroidComparison: 'unrun',
};
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const contexts = [];
const pages = [];
const expectedCancelledGraphPages = new WeakSet();
const screen = page => page.locator('.native-pass-screen');
const profile = page => page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
const visibleRasterPaths = async page => page.locator('.native-pass-screen image').evaluateAll(images => images
  .map(image => image.getAttribute('href') ?? image.getAttributeNS('http://www.w3.org/1999/xlink', 'href'))
  .filter(Boolean).map(path => new URL(path, location.href).pathname));

async function makePage({ width = 1280, height = 720, touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  contexts.push(context);
  const page = await context.newPage();
  pages.push(page);
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => {
    const reason = request.failure()?.errorText ?? 'unknown failure';
    const audioAbort = reason === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(request.url());
    const cancelledGraph = reason === 'net::ERR_ABORTED' && new URL(request.url()).pathname === GRAPH_URL && expectedCancelledGraphPages.has(page);
    if (audioAbort) report.expectedAudioAborts.push(`${reason} ${request.url()}`);
    else if (cancelledGraph) (report.expectedCancelledGraphRequests ??= []).push(`${reason} ${request.url()}`);
    else report.failedRequests.push(`${reason} ${request.url()}`);
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() };
    const path = new URL(response.url()).pathname;
    (response.status() === 503 && (path === GRAPH_URL || report.injectedRasters?.includes(path)) ? report.expectedHttp : report.unexpectedHttp).push(item);
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  await page.waitForLoadState('networkidle');
  return page;
}

async function openPass(page, activation = 'click') {
  const homePass = page.locator('.native-home [data-action="pass"]');
  if (activation === 'tap') await homePass.tap(); else await homePass.click();
  await screen(page).waitFor();
  return screen(page);
}

async function assertNativePass(pass, tab) {
  assert.equal(await pass.getAttribute('data-pass-tab'), tab);
  assert.equal(await pass.getAttribute('data-pass-status'), 'native-source');
  assert.equal(await pass.locator('.local-pass-reward-row').count(), 0);
  assert.match(await pass.innerText(), /SEASON 56/);
  assert.match(await pass.innerText(), /175\/950/);
  if (tab === 'track') assert.equal(await pass.locator('[data-native-path^="brawlpass_reward_"]').count() > 0, true);
  for (const root of ['vault_pass_center', 'vault_pass_screen_header', 'vault_pass_hud_left']) {
    assert.equal(await pass.locator(`[data-native-path="${root}"]`).count(), 1, `${root} is the source-authored pass scene root`);
  }
  assert.equal(await pass.locator('[data-native-path="vault_pass_center/center_bg_top"]').count(), 1);
  assert.equal(await pass.locator('[data-native-path="vault_pass_center/center_bg_bottom"]').count(), 1);
  assert.equal(await pass.locator('[data-native-path="vault_pass_center/bg_pattern"]').count(), 1);
  const background = await pass.locator('[data-native-path="vault_pass_center/center_bg_top"]').evaluate(node => {
    const box = node.getBoundingClientRect(); return { left: box.left, right: box.right, viewport: innerWidth };
  });
  assert.ok(background.left <= .1 && background.right >= background.viewport - .1, `Pass background covers the viewport: ${JSON.stringify(background)}`);
  for (const hidden of ['@0', '@4', '@5', 'scroll_area', 'tail']) {
    assert.equal(await pass.locator(`[data-native-path="vault_pass_center/${hidden}"]`).count(), 0, `${hidden} still requires native season/catalog bindings`);
  }
  assert.equal(await pass.locator('[data-native-path="vault_pass_hud_left/open_vault_button"][data-action="pass-vault-toggle"]').count(), 1);
  for (const path of [
    'vault_pass_hud_left/season_name_txt', 'vault_pass_hud_left/season_banner', 'vault_pass_hud_left/season_skin',
    'vault_pass_hud_left/currencies', 'vault_pass_hud_left/button_upgrade',
    'vault_pass_hud_left/open_vault_big_button',
    'vault_pass_screen_header/header_anim/track/header_gem_resource', 'vault_pass_screen_header/header_anim/track/header_craft_resource',
    'vault_pass_screen_header/header_anim/track/header_power_points_resource', 'vault_pass_screen_header/header_anim/track/header_cosmetic_coins_resource',
    'vault_pass_screen_header/header_anim/vault/key_resources',
  ]) assert.equal(await pass.locator(`[data-native-path="${path}"]`).count(), 0, `${path} remains gated on native account/catalog bindings`);
}

async function observeHeaderTransition(page, action, expectedTab, expectedFrames) {
  const header = graph.clips[graph.exports.vault_pass_screen_header];
  const animation = graph.clips[header.children[header.names.indexOf('header_anim')]];
  const expectedPoses = expectedFrames.map(frame => animation.frames[frame].map(([child, matrix, color]) => ({
    name: animation.names[child], transform: `matrix(${graph.matrices[matrix].join(' ')})`, color,
  })));
  await page.evaluate(tab => {
    const probe = { poses: [], done: false, started: null, armed: performance.now(), tab, request: 0, failure: null };
    window.__passHeaderTransition = probe;
    const sample = now => {
      const root = document.querySelector('.native-pass-screen');
      if ((!root && probe.started !== null) || now - probe.armed > 3000) {
        probe.failure = 'Pass transition was interrupted or never started'; probe.done = true; return;
      }
      if (root?.getAttribute('data-pass-tab') === probe.tab) {
        probe.started ??= now;
        const animation = root.querySelector('[data-native-path="vault_pass_screen_header/header_anim"]');
        const pose = [...animation.querySelectorAll(':scope > g[data-native-motion]')].map(node => ({
          name: node.firstElementChild?.getAttribute('data-native-path')?.split('/').at(-1),
          transform: node.getAttribute('transform'),
          color: node.hasAttribute('filter') ? Number(node.getAttribute('filter')?.match(/^url\(#pass-screen-color-(\d+)\)$/)?.[1] ?? NaN) : 0,
        }));
        if (JSON.stringify(probe.poses.at(-1)) !== JSON.stringify(pose)) probe.poses.push(pose);
        if (now - probe.started >= 500) probe.done = true;
      }
      if (!probe.done) probe.request = requestAnimationFrame(sample);
    };
    probe.request = requestAnimationFrame(sample);
  }, expectedTab);
  try {
  await action();
  await page.waitForFunction(() => window.__passHeaderTransition?.done, undefined, { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__passHeaderTransition.failure), null);
  const poses = await page.evaluate(() => window.__passHeaderTransition.poses);
  assert.ok(poses.length > 1, 'at least one intermediate pose and the final pose were sampled');
  let previous = -1;
  const sampledFrames = poses.map(pose => {
    const index = expectedPoses.findIndex((expected, candidate) => candidate >= previous && JSON.stringify(expected) === JSON.stringify(pose));
    assert.ok(index >= 0, `sample is an ordered source-authored transform/color pose: ${JSON.stringify(pose)}`);
    previous = index;
    return expectedFrames[index];
  });
  assert.deepEqual(poses.at(-1), expectedPoses.at(-1), 'one-shot animation holds the exact source final pose');
  const held = await page.locator('.native-pass-screen [data-native-path="vault_pass_screen_header/header_anim"]').innerHTML();
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.native-pass-screen [data-native-path="vault_pass_screen_header/header_anim"]').innerHTML(), held, 'final pose remains held without looping');
  return { expectedSourceFrames: expectedFrames, sampledFrames, settled: true };
  } finally {
    if (!page.isClosed()) await page.evaluate(() => { cancelAnimationFrame(window.__passHeaderTransition?.request); delete window.__passHeaderTransition; });
  }
}

async function assertLobby(page) {
  await page.waitForSelector('.native-pass-screen', { state: 'detached' });
  await page.waitForSelector('.native-pass-information', { state: 'detached' });
  await page.waitForSelector('.native-home');
}

async function exerciseFailure(kind, rasterPath) {
  const page = await makePage();
  const before = await profile(page);
  const expected503 = kind === 'graph-503' || kind === 'raster-503';
  const path = kind === 'raster-503' ? rasterPath : GRAPH_URL;
  if (kind === 'raster-503') (report.injectedRasters ??= []).push(path);
  await page.route(`**${path}`, route => kind === 'graph-hash'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"source":"corrupt"}' })
    : route.fulfill({ status: 503, body: `injected ${kind} failure` }), { times: 1 });
  await page.locator('.native-home [data-action="pass"]').click();
  await page.locator('.native-notice').waitFor();
  await page.waitForFunction(() => document.querySelector('.native-notice')?.textContent.includes('COULD NOT LOAD'));
  assert.equal(await screen(page).count(), 0, 'failed acquisition never leaves a partial Pass screen');
  assert.equal(await profile(page), before, 'failed acquisition does not mutate profile data');
  if (expected503) assert.ok(report.expectedHttp.some(item => item.status === 503 && new URL(item.url).pathname === path), `${kind} 503 is classified as injected`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-notice', { state: 'detached' });
  const retry = await openPass(page);
  await assertNativePass(retry, 'track');
  assert.equal(await profile(page), before, 'successful retry leaves the local profile unchanged');
  await page.screenshot({ path: `${CONFIG.output}/${kind}-retry.png` });
  report.screenshots.push(`${kind}-retry.png`);
  await page.waitForLoadState('networkidle');
  report.checks.push(`${kind}: failure shows COULD NOT LOAD without partial UI or profile mutation; returning Home and retrying opens the track screen.`);
  await page.close();
}

async function cancelPendingLoad(kind) {
  const page = await makePage();
  const before = await profile(page);
  let release;
  let reached;
  const gate = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { reached = resolve; });
  await page.route(`**${GRAPH_URL}`, async route => { reached(); await gate; await route.continue(); }, { times: 1 });
  await page.locator('.native-home [data-action="pass"]').click();
  await page.locator('.asset-loading').waitFor();
  await waiting;
  expectedCancelledGraphPages.add(page);
  if (kind === 'escape') await page.keyboard.press('Escape');
  else await page.locator('.asset-loading [data-action="cancel-load"]').click();
  release();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(150);
  assert.equal(await screen(page).count(), 0, `${kind} during acquisition cannot open the Pass screen later`);
  assert.equal(await page.locator('.asset-loading').count(), 0, 'cancelled acquisition releases its loading panel');
  assert.equal(await profile(page), before);
  await page.locator('.native-home [data-action="pass"]').click();
  await assertNativePass(screen(page), 'track');
  report.checks.push(`delayed graph request cancelled by ${kind} closes .asset-loading and never opens late; retry works without profile changes`);
  await page.close();
}

try {
  const desktop = await makePage();
  const beforeProfile = await profile(desktop);
  const pass = await openPass(desktop);
  await assertNativePass(pass, 'track');
  const rasterPaths = [...new Set((await visibleRasterPaths(desktop)).filter(path => spritePaths.has(path)))];
  assert.ok(rasterPaths.length > 0, 'the screen visibly references at least one raster from the published graph');
  report.referencedRasters = rasterPaths;
  await desktop.waitForLoadState('networkidle');
  await desktop.screenshot({ path: `${CONFIG.output}/track-1280x720.png` }); report.screenshots.push('track-1280x720.png');

  const enterVault = await observeHeaderTransition(desktop, () => pass.locator('[data-action="pass-vault-toggle"]').click(), 'vault', [0,1,2,3,4,5,6,7,8]);
  await assertNativePass(pass, 'vault');
  assert.equal(await pass.locator('[data-native-path="vault_pass_screen_header/header_anim/vault/button_info"][data-action="pass-information"]').count(), 1);
  await desktop.screenshot({ path: `${CONFIG.output}/vault-1280x720.png` }); report.screenshots.push('vault-1280x720.png');
  await pageFocusAndResize(desktop, pass);
  const info = pass.locator('[data-action="pass-information"]');
  await info.click();
  const infoScreen = desktop.locator('.native-pass-information');
  await infoScreen.waitFor();
  assert.equal(await infoScreen.locator('[data-native-path="vault_pass_info_screen_center/ok_button"][data-action="vault-pass-info-got-it"]').count(), 1);
  assert.equal(await profile(desktop), beforeProfile);
  await desktop.keyboard.press('Escape');
  await infoScreen.waitFor({ state: 'detached' });
  await assertNativePass(pass, 'vault');
  assert.equal(await desktop.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-information', 'INFO Escape restores focus to the source header button');

  const returnTrack = await observeHeaderTransition(desktop, () => pass.locator('[data-action="pass-vault-toggle"]').click(), 'track', [12,13,14,15,16,17,18,19,20]);
  await assertNativePass(pass, 'track');
  await desktop.keyboard.press('Escape');
  await assertLobby(desktop);
  assert.equal(await profile(desktop), beforeProfile);
  await desktop.locator('.native-home [data-action="pass"]').click();
  await assertNativePass(screen(desktop), 'track');
  await desktop.locator('.native-pass-screen [data-action="pass-vault-toggle"]').click();
  await pageFocusAndResize(desktop, screen(desktop));
  await screen(desktop).locator('[data-action="close"]').click();
  await assertNativePass(screen(desktop), 'track');
  await screen(desktop).locator('[data-action="close"]').click();
  await assertLobby(desktop);
  assert.equal(await profile(desktop), beforeProfile, 'nativeBack closes the pass route without profile changes');
  await desktop.screenshot({ path: `${CONFIG.output}/closed-1280x720.png` }); report.screenshots.push('closed-1280x720.png');

  await desktop.waitForLoadState('networkidle');
  await desktop.reload();
  await desktop.waitForSelector('.native-home');
  await desktop.waitForLoadState('networkidle');
  assert.equal(await screen(desktop).count(), 0, 'reload returns to lobby rather than persisting a Pass route');
  const profileAfterReload = JSON.parse(await profile(desktop));
  const profileBeforeReload = JSON.parse(beforeProfile);
  delete profileAfterReload.haptics;
  delete profileBeforeReload.haptics;
  assert.deepEqual(profileAfterReload, profileBeforeReload, 'reload leaves account/profile fields unchanged by the local pass');
  report.checks.push('Route, tab, dismissal, nativeBack, Home and reload navigation preserve localStorage and reopen from Track.');
  report.checks.push({ name: 'Vault header transition playback settles once on each direction', enterVault, returnTrack });

  const touch = await makePage({ width: 844, height: 390, touch: true });
  const touchProfile = await profile(touch);
  const touchPass = await openPass(touch, 'tap');
  await assertNativePass(touchPass, 'track');
  const touchTransition = await observeHeaderTransition(touch, () => touchPass.locator('[data-action="pass-vault-toggle"]').tap(), 'vault', [0,1,2,3,4,5,6,7,8]);
  report.checks.push({ name: 'Touch source transition', ...touchTransition });
  await pageFocusAndResize(touch, touchPass, 844, 390);
  await touch.screenshot({ path: `${CONFIG.output}/vault-touch-844x390.png` }); report.screenshots.push('vault-touch-844x390.png');
  await touchPass.locator('[data-action="pass-information"]').tap();
  await touch.waitForSelector('.native-pass-information');
  await touch.keyboard.press('Escape');
  await touch.waitForSelector('.native-pass-information', { state: 'detached' });
  await touchPass.locator('[data-action="lobby"]').tap();
  await assertLobby(touch);
  assert.equal(await profile(touch), touchProfile);
  report.checks.push('Touch-enabled 844×390 opens Track, toggles Vault, resizes, opens INFO, dismisses and returns to lobby.');
  await touch.waitForLoadState('networkidle');
  await touch.close();

  await exerciseFailure('graph-503', rasterPaths[0]);
  await exerciseFailure('graph-hash', rasterPaths[0]);
  await exerciseFailure('raster-503', rasterPaths[0]);
  await cancelPendingLoad('escape');
  await cancelPendingLoad('button');

  assert.deepEqual(report.errors, [], 'uncaught browser page errors');
  assert.deepEqual(report.failedRequests, [], 'unexpected failed requests');
  assert.deepEqual(report.unexpectedHttp, [], 'unexpected HTTP responses');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error?.stack ?? String(error); process.exitCode = 1;
  for (const page of pages) if (!page.isClosed()) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser.close();
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

async function pageFocusAndResize(page, pass, width = 844, height = 390) {
  const action = pass.locator('[data-action="pass-vault-toggle"]');
  await action.focus();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-vault-toggle');
  const profileBefore = await profile(page);
  await page.setViewportSize({ width, height });
  await page.waitForFunction(() => {
    const root = document.querySelector('.native-pass-screen > svg');
    return root && Math.abs(root.getBoundingClientRect().width - innerWidth) < 0.01;
  });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-vault-toggle', 'resize restores focus to the same route action');
  assert.equal(await profile(page), profileBefore, 'resizing leaves profile storage unchanged');
}
