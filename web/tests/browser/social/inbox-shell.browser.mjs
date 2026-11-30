import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/inbox-shell';
const report = { status: 'running', url, cases: [], errors: [], httpErrors: [], failedRequests: [], expectedMediaAborts: [], bundle: null,
  limits: ['Disconnected source shell; no message or active tab is synthesized.', 'Browser placement and fonts are adapters; Android unrun.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of [{ width: 1280, height: 720, touch: false }, { width: 844, height: 390, touch: true }]) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, hasTouch: viewport.touch, isMobile: viewport.touch });
    const page = await context.newPage(); page.setDefaultTimeout(30000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) report.httpErrors.push({ url: response.url(), status: response.status() }); });
    page.on('requestfailed', request => {
      const failure = { url: request.url(), error: request.failure()?.errorText };
      (failure.error === 'net::ERR_ABORTED' && request.resourceType() === 'media'
        && /^\/assets\/audio\/(menu|battle|shot)\.ogg$/.test(new URL(failure.url).pathname)
        ? report.expectedMediaAborts : report.failedRequests).push(failure);
    });
    await context.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Synthetic Player', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: { shelly: 123 }, wins: 7, played: 9, sound: false, music: false, volume: 0.35, history: [] })));
    const act = async selector => viewport.touch ? page.locator(selector).last().tap() : page.locator(selector).last().click();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.native-home');
      const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
      const bytes = await (await page.request.get(new URL(entry, url).href)).body();
      const bundle = { path: entry, sha256: createHash('sha256').update(bytes).digest('hex') };
      if (report.bundle) assert.deepEqual(bundle, report.bundle); else report.bundle = bundle;
      const profile = await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1'));
      await act('[data-action="menu"]'); await page.waitForSelector('.native-nav-menu');
      await act('[data-action="navigation-unavailable:inbox"]'); await page.waitForSelector('.native-inbox');
      const inbox = page.locator('.native-inbox');
      await inbox.locator('[data-native-path="screen_header/title_txt"]').getByText('INBOX', { exact: true }).waitFor();
      await inbox.locator('[role="status"]').getByText('Inbox is unavailable.', { exact: true }).waitFor();
      for (const path of ['inbox_popup/empty_txt', 'inbox_popup/tab_0/ticker', 'inbox_popup/tab_1/ticker', 'inbox_popup/popup/close_button', 'inbox_popup/popup/back_button']) {
        assert.equal(await inbox.locator(`[data-native-path="${path}"]`).count(), 0, `hidden ${path}`);
      }
      assert.equal(await inbox.locator('[data-native-path="inbox_popup/tab_0"]').getAttribute('aria-disabled'), 'true');
      await inbox.locator('[data-action="close"]').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.native-inbox')), true);
      await page.setViewportSize({ width: viewport.width - 1, height: viewport.height });
      assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.native-inbox')), true);
      await page.screenshot({ path: `${output}/inbox-${viewport.width}.png` });
      await inbox.locator('[data-action="close"]').focus(); await page.keyboard.press('Enter');
      await page.waitForSelector('.native-inbox', { state: 'detached' });
      assert.equal(await page.locator('.native-nav-menu').count(), 1);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'navigation-unavailable:inbox');
      await act('[data-action="navigation-unavailable:inbox"]'); await page.waitForSelector('.native-inbox');
      await act('.native-inbox [data-action="close"]'); await page.waitForSelector('.native-inbox', { state: 'detached' });
      await act('[data-action="navigation-unavailable:inbox"]'); await page.waitForSelector('.native-inbox');
      await act('.native-inbox [data-action="lobby"]'); await page.waitForSelector('.native-inbox', { state: 'detached' });
      assert.equal(await page.locator('.native-nav-menu').count(), 0);
      assert.equal(await page.locator('.native-home').count(), 1);
      assert.equal(await page.evaluate(() => localStorage.getItem('brawlstars.dev.profile.v1')), profile);
      report.cases.push({ ...viewport, sourceHeader: true, sourceBody: true, unknownCollectionHidden: true, keyboardAndPointerBack: true, homeReturnsWithoutProfileSave: true, resizeFocus: true, profileUnchanged: true, status: 'passed' });
      await page.waitForLoadState('networkidle');
    } catch (error) {
      await page.screenshot({ path: `${output}/failure-${viewport.width}.png` }).catch(() => {});
      throw error;
    } finally { await context.close(); }
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.httpErrors, []); assert.deepEqual(report.failedRequests, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser.close(); await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify(report, null, 2));
