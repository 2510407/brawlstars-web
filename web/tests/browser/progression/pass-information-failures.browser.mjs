import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/pass-information-failures', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
const GRAPH = '/assets/native/vault_information/ui.json';
const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/vault_information/ui.json', import.meta.url), 'utf8'));
const RASTER = Object.values(graph.sprites)[0].path;
const report = { status: 'running', url: CONFIG.url, checks: [], errors: [], failedRequests: [], unexpectedHttp: [], expectedHttp: [], expectedAudioAborts: [], nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch();
let current;
const expected503 = new Set();
async function page() {
  const result = await browser.newPage({ viewport: { width: 1280, height: 720 } }); result.setDefaultTimeout(CONFIG.timeout);
  result.on('pageerror', error => report.errors.push(error.message));
  result.on('requestfailed', request => {
    const failure = { url: request.url(), error: request.failure()?.errorText };
    const legacy = failure.error === 'net::ERR_ABORTED' && /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(failure.url);
    (legacy ? report.expectedAudioAborts : report.failedRequests).push(failure);
  });
  result.on('response', response => {
    if (response.status() < 400) return;
    const item = { url: response.url(), status: response.status() };
    (response.status() === 503 && expected503.has(new URL(response.url()).pathname) ? report.expectedHttp : report.unexpectedHttp).push(item);
  });
  await result.goto(CONFIG.url); await result.waitForSelector('.native-home'); await result.waitForLoadState('networkidle');
  return result;
}
const profile = target => target.evaluate(key => localStorage.getItem(key), CONFIG.profile);
const passScreen = target => target.locator('.native-pass-screen');
async function enterVault(target) {
  await target.locator('.native-home [data-action="pass"]').click();
  const pass = passScreen(target);
  await pass.waitFor();
  assert.equal(await pass.getAttribute('data-pass-tab'), 'track');
  assert.equal(await pass.getAttribute('data-pass-status'), 'unavailable');
  assert.match(await pass.textContent(), /Season and account data unavailable\./);
  await pass.locator('[data-action="pass-vault-toggle"]').click();
  await target.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'vault');
  await target.evaluate(() => new Promise(resolve => { let frames = 8; const next = () => --frames ? requestAnimationFrame(next) : resolve(); requestAnimationFrame(next); }));
  await pass.locator('[data-action="pass-information"]').waitFor();
  return pass;
}
async function open(target) { const pass = await enterVault(target); await pass.locator('[data-action="pass-information"]').click(); }
async function ownerMatchesViewport(target) {
  return target.evaluate(() => {
    const home = document.querySelector('.native-home > svg').viewBox.baseVal;
    const owner = document.querySelector('.native-pass-screen > svg').viewBox.baseVal;
    return { home: { width: home.width, height: home.height }, owner: { width: owner.width, height: owner.height } };
  });
}
try {
  for (const failure of ['http', 'hash', 'raster']) {
    current = await page(); const before = await profile(current);
    if (failure === 'http') {
      expected503.add(GRAPH);
      await current.route('**' + GRAPH, route => route.fulfill({ status: 503, body: 'injected Vault graph failure' }), { times: 1 });
    } else if (failure === 'hash') await current.route('**' + GRAPH, route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }), { times: 1 });
    else {
      expected503.add(RASTER);
      await current.route('**' + RASTER, route => route.fulfill({ status: 503, body: 'injected Vault raster failure' }), { times: 1 });
    }
    await open(current);
    await current.waitForFunction(() => document.querySelector('.native-notice')?.textContent.includes('COULD NOT LOAD'));
    assert.equal(await current.locator('.native-pass-information').count(), 0);
    assert.equal(await profile(current), before);
    await current.keyboard.press('Escape'); await current.waitForSelector('.native-notice', { state: 'detached' });
    await open(current); await current.waitForSelector('.native-pass-information');
    await current.locator('.native-pass-information [data-action="vault-pass-info-got-it"]').click();
    await current.waitForSelector('.native-pass-information', { state: 'detached' });
    assert.equal(await profile(current), before);
    await current.waitForLoadState('networkidle'); await current.close(); current = null;
    report.checks.push(`${failure}: failed acquisition preserves profile, releases the request and permits a fresh UI retry`);
  }
  for (const cancellation of ['button', 'escape', 'native-back', 'tab-toggle', 'return']) {
    const cancel = cancellation !== 'return';
    current = await page(); const before = await profile(current);
    let release, reached;
    const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { reached = resolve; });
    await current.route('**' + GRAPH, async route => { reached(); await gate; await route.continue(); }, { times: 1 });
    await open(current); await waiting;
    await current.setViewportSize({ width: 844, height: 390 });
    if (cancellation === 'button') await current.locator('[data-action="cancel-load"]').click();
    else if (cancellation === 'escape') await current.keyboard.press('Escape');
    else if (cancellation === 'native-back') await current.locator('.native-pass-screen [data-action="close"]').press('Enter');
    else if (cancellation === 'tab-toggle') await current.locator('.native-pass-screen [data-action="pass-vault-toggle"]').press('Enter');
    release();
    if (!cancel) {
      await current.waitForSelector('.native-pass-information');
      await current.locator('.native-pass-information [data-action="vault-pass-info-got-it"]').click();
      await current.waitForSelector('.native-pass-information', { state: 'detached' });
    }
    await current.waitForLoadState('networkidle');
    assert.equal(await current.locator('.native-pass-information').count(), 0, 'cancelled/closed acquisition cannot leave or reopen a child');
    const geometry = await ownerMatchesViewport(current);
    await current.screenshot({ path: `${CONFIG.output}/${cancellation}-after-pending-resize.png` });
    assert.deepEqual(geometry.owner, geometry.home, `Pass owner must use the current logical viewport: ${JSON.stringify(geometry)}`);
    assert.equal(await current.evaluate(() => document.activeElement?.getAttribute('data-action')), cancellation === 'tab-toggle' ? 'pass-vault-toggle' : 'pass-information');
    assert.equal(await profile(current), before);
    if (cancellation === 'tab-toggle') await current.locator('.native-pass-screen [data-action="pass-vault-toggle"]').click();
    await current.locator('.native-pass-screen [data-action="pass-information"]').click(); await current.waitForSelector('.native-pass-information');
    await current.keyboard.press('Escape'); await current.waitForSelector('.native-pass-information', { state: 'detached' });
    await current.keyboard.press('Escape');
    await current.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'track');
    await current.keyboard.press('Escape'); await current.waitForSelector('.native-pass-screen', { state: 'detached' });
    await current.waitForLoadState('networkidle'); await current.close(); current = null;
    report.checks.push(`${cancellation} after pending resize retains the current owner viewport, INFO focus and unchanged profile; reentry works`);
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedRequests, []); assert.deepEqual(report.unexpectedHttp, []);
  assert.equal(report.expectedHttp.length, 2);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (current && !current.isClosed()) await current.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
} finally {
  await browser.close(); await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
}
