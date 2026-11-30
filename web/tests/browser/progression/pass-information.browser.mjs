import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/pass-information', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
const graph = JSON.parse(await readFile(new URL('../../../public/assets/native/vault_information/ui.json', import.meta.url), 'utf8'));
const texts = JSON.parse(await readFile(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const spritePaths = Object.values(graph.sprites).map(sprite => sprite.path);
const tids = [
  'TID_INFO_BUTTON_GOTIT', 'TID_VAULT_INFO_POPUP_INFO1', 'TID_VAULT_INFO_POPUP_INFO2',
  'TID_VAULT_INFO_POPUP_INFO3', 'TID_VAULT_INFO_POPUP_INFO4', 'TID_VAULT_INFO_POPUP_SUBTITLE',
  'TID_VAULT_INFO_POPUP_TITLE', 'TID_VAULT_PLUS_EXCLUSIVE', 'TID_VAULT_TYPE_BRAWLER',
  'TID_VAULT_TYPE_BUDDY', 'TID_VAULT_TYPE_CURRENCY', 'TID_VAULT_TYPE_SKIN'
];
const report = { status: 'running', url: CONFIG.url, checks: [], errors: [], networkErrors: [], expectedAudioAborts: [], screenshots: [], browserRun: true, nativeAndroidComparison: 'unrun' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let context;
const pages = [];
const attachDiagnostics = page => {
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('requestfailed', request => {
    const reason = request.failure()?.errorText ?? 'unknown failure';
    const expectedAudioAbort = /\/assets\/audio\/(menu|battle|shot)\.ogg(?:[?#]|$)/.test(request.url()) && reason === 'net::ERR_ABORTED';
    (expectedAudioAbort ? report.expectedAudioAborts : report.networkErrors).push(`${reason} ${request.url()}`);
  });
  page.on('response', response => { if (response.status() >= 400) report.networkErrors.push(`${response.status()} ${response.url()}`); });
};
const passScreen = page => page.locator('.native-pass-screen');
const openVault = async page => {
  await page.locator('.native-home [data-action="pass"]').click();
  const pass = passScreen(page);
  await pass.waitFor();
  assert.equal(await pass.getAttribute('data-pass-tab'), 'track');
  assert.equal(await pass.getAttribute('data-pass-status'), 'unavailable');
  assert.match(await pass.textContent(), /Season and account data unavailable\./);
  await pass.locator('[data-action="pass-vault-toggle"]').click();
  await page.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'vault');
  await page.evaluate(() => new Promise(resolve => { let frames = 8; const next = () => --frames ? requestAnimationFrame(next) : resolve(); requestAnimationFrame(next); }));
  await pass.locator('[data-action="pass-information"]').waitFor();
  return pass;
};
const openPassInfo = async page => {
  const pass = await openVault(page);
  const infoButton = pass.locator('[data-action=pass-information]');
  await infoButton.click();
  const screen = page.locator('.native-pass-information');
  await screen.waitFor();
  return { pass, infoButton, screen };
};
const cleanText = value => (value ?? '').replace(/\\+n/g, '\n').replace(/\r\n?/g, '\n');
try {
  context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage(); pages.push(page); page.setDefaultTimeout(CONFIG.timeout); attachDiagnostics(page);
  const successfulRequests = new Set();
  page.on('response', response => { if (response.status() < 400) successfulRequests.add(new URL(response.url()).pathname); });
  const spriteResponses = spritePaths.map(path => page.waitForResponse(response => new URL(response.url()).pathname === path && response.ok(), { timeout: CONFIG.timeout }));
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); await page.waitForLoadState('networkidle');
  const beforeProfile = await page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  const before = JSON.parse(beforeProfile);
  const { pass, infoButton, screen } = await openPassInfo(page);
  assert.equal(await screen.getAttribute('aria-label'), texts.TID_VAULT_INFO_POPUP_TITLE);
  assert.equal(await pass.getAttribute('data-pass-tab'), 'vault');
  const sourceText = await screen.textContent();
  assert.ok(!/\b\d+\s*(?:coins?|gems?|bling|power points?|xp)\b/i.test(sourceText), 'the information screen must not invent wallet or XP amounts');
  assert.equal(await screen.locator('[data-action]').count(), 1, 'only the authored Got It action is exposed');
  assert.equal(await screen.locator('[data-native-path="vault_pass_info_screen_center/ok_button"][data-action="vault-pass-info-got-it"]').count(), 1);
  for (const tid of tids) assert.equal(await screen.locator(`[data-native-path$="/${tid}"]`).count(), 1, `source localization ${tid}`);
  await Promise.all(spriteResponses);
  assert.equal(new Set(spritePaths).size, 27);
  assert.ok(spritePaths.every(path => successfulRequests.has(path)), 'all 27 authored image asset URLs returned successfully');
  const localized = texts;
  for (const tid of tids) {
    const expected = cleanText(localized[tid]);
    const field = screen.locator(`[data-native-path$="/${tid}"]`);
    const actual = await field.textContent();
    assert.ok(expected, `localized source text ${tid}`);
    assert.ok(!actual?.includes('\\n'), `${tid} contains no unnormalized newline token`);
    assert.ok(await field.locator('tspan').count() >= expected.split('\n').length, `${tid} retains localized paragraph lines`);
  }
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), beforeProfile, 'opening source information leaves the profile unchanged');
  const currentProfile = JSON.parse(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile));
  assert.deepEqual(currentProfile, before);
  await page.screenshot({ path: `${CONFIG.output}/desktop.png` }); report.screenshots.push('desktop.png');

  await page.keyboard.press('Escape');
  await screen.waitFor({ state: 'detached' });
  assert.equal(await pass.getAttribute('data-pass-tab'), 'vault');
  await infoButton.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-information', 'Escape returns focus to the information link');
  await infoButton.press('Enter');
  await screen.waitFor();
  await page.locator('.native-pass-information [data-action="vault-pass-info-got-it"]').focus();
  await page.keyboard.press('Enter');
  await screen.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-information', 'Got It keyboard activation returns focus');

  const identityBeforeResize = await page.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  await infoButton.click(); await screen.waitFor();
  const second = { screen };
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => {
    const svg = document.querySelector('.native-pass-information svg');
    return svg && Math.abs(svg.getBoundingClientRect().width - innerWidth) < 0.01;
  });
  assert.equal(await second.screen.locator('[data-native-path$="/TID_VAULT_INFO_POPUP_TITLE"]').count(), 1);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), identityBeforeResize, 'touch-size resize leaves the profile unchanged');
  await page.screenshot({ path: `${CONFIG.output}/touch.png` }); report.screenshots.push('touch.png');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForFunction(() => {
    const svg = document.querySelector('.native-pass-information svg');
    return svg && Math.abs(svg.getBoundingClientRect().width - innerWidth) < 0.01;
  });
  await page.locator('.native-pass-information [data-action="vault-pass-info-got-it"]').click();
  await second.screen.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'pass-information', 'Got It click returns focus');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.profile), identityBeforeResize);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'track');
  await page.locator('.native-pass-screen [data-action="close"]').click();
  await page.waitForSelector('.native-pass-screen', { state: 'detached' });
  const touch = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }); pages.push(touch); touch.setDefaultTimeout(CONFIG.timeout); attachDiagnostics(touch);
  await touch.goto(CONFIG.url); await touch.waitForSelector('.native-home'); await touch.waitForLoadState('networkidle');
  const touchProfile = await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile);
  const touchPass = await openVault(touch);
  await touchPass.locator('[data-action="pass-information"]').tap();
  await touch.waitForSelector('.native-pass-information');
  await touch.screenshot({ path: `${CONFIG.output}/touch-device.png` }); report.screenshots.push('touch-device.png');
  await touch.locator('.native-pass-information [data-action="vault-pass-info-got-it"]').tap(); await touch.waitForSelector('.native-pass-information', { state: 'detached' });
  await touch.keyboard.press('Escape');
  await touch.waitForFunction(() => document.querySelector('.native-pass-screen')?.getAttribute('data-pass-tab') === 'track');
  await touch.keyboard.press('Escape');
  await touch.waitForSelector('.native-pass-screen', { state: 'detached' });
  assert.equal(await touch.evaluate(key => localStorage.getItem(key), CONFIG.profile), touchProfile);
  await touch.waitForLoadState('networkidle'); await touch.close();
  report.checks.push('The unavailable Pass track opens Vault before exposing the separate authored information scene, without changing profile data or inventing values.');
  report.checks.push('All 12 localization fields and all 27 published sprite URLs are present and successful.');
  report.checks.push('Got It click, Got It Enter, Escape, focus restoration, desktop and touch resize.');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.networkErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error);
  for (const page of pages) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  if (context) { for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await context.close(); }
  await browser.close();
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
