import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const OUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'research/verification/profile-background-motion-20261129'));
const URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles = ['web/src/ui/profile/profile-background.ts', 'web/src/ui/core/native-motion.ts', 'web/src/ui/core/native.ts', 'web/src/ui/shell/app.ts'];
const sourceHashes = Object.fromEntries(await Promise.all(sourceFiles.map(async name => [name, hash(await readFile(path.join(ROOT, name)))])));
const runner = await readFile(import.meta.filename);
const report = {
  status: 'running', url: URL, sourceHashes, runnerSha256: hash(runner), checks: [], errors: [], failedResponses: [],
  scope: 'Runtime behavior of the Profile popup blue background on DEV 5176: movement, reduced-motion changes, document visibility pause/resume, resize, close/reopen, and detached motion writes.',
  limits: ['No FPS or performance claim.', 'No native Android comparison; this is a browser lifecycle check of the Profile background only.', 'Headless Chromium visibility pause/resume is exercised through the document hidden property and visibilitychange event because its tabs remain visible.']
};
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.failedResponses.push(`${r.status()} ${r.url()}`); });
  await page.goto(URL);
  await page.locator('.native-home [data-action=profile]').first().click();
  await page.waitForSelector('.native-profile [data-profile-background=bg_anim_skulls]');

  const readState = () => page.evaluate(() => {
    const host = document.querySelector('.native-profile [data-profile-background="bg_anim_skulls"]');
    const nodes = host ? [...host.querySelectorAll('[data-native-motion]')] : [];
    const signature = nodes.map(node => [node.getAttribute('data-native-motion'), node.getAttribute('transform'), node.getAttribute('filter'), node.getAttribute('style')]).join('|');
    return { count: nodes.length, connected: nodes.filter(node => node.isConnected).length, signature, hostConnected: !!host?.isConnected };
  });
  const initial = await readState();
  assert.equal(initial.count, 432, 'Profile background must expose all authored motion bindings');
  assert.equal(initial.connected, 432, 'Every active Profile background binding must be connected');
  report.bindings = initial.count;
  await page.screenshot({ path: path.join(OUT, 'profile-motion-normal-start.png') });
  await page.waitForTimeout(1100);
  const moved = await readState();
  assert.notEqual(moved.signature, initial.signature, 'Background must advance during normal motion playback');
  report.checks.push('Normal motion: SVG timeline state changed over 1.1 seconds.');
  await page.screenshot({ path: path.join(OUT, 'profile-motion-normal-later.png') });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(80);
  const reduced = await readState();
  await page.waitForTimeout(500);
  const reducedLater = await readState();
  assert.equal(reducedLater.signature, reduced.signature, 'Reduced motion must settle and stop advancing the background timeline');
  report.checks.push('Reduced motion: media preference change stopped the background at its reduced-motion pose.');
  await page.screenshot({ path: path.join(OUT, 'profile-motion-reduced.png') });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(80);
  const resumedReduced = await readState();
  await page.waitForTimeout(500);
  const resumedReducedLater = await readState();
  assert.notEqual(resumedReducedLater.signature, resumedReduced.signature, 'Normal motion preference must resume timeline playback');
  report.checks.push('Preference resumed: changing back to no-preference restarted background playback.');

  await page.evaluate(() => {
    window.__profileDocumentHidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__profileDocumentHidden });
    window.__setProfileDocumentHidden = value => {
      window.__profileDocumentHidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    window.__setProfileDocumentHidden(true);
  });
  await page.waitForFunction(() => document.hidden === true);
  const hidden = await readState();
  await page.waitForTimeout(500);
  const hiddenLater = await readState();
  assert.equal(hiddenLater.signature, hidden.signature, 'Hidden document must not advance background animations');
  report.checks.push('Document pause: document.hidden=true plus visibilitychange froze the sampled SVG state.');
  await page.evaluate(() => window.__setProfileDocumentHidden(false));
  await page.waitForFunction(() => document.hidden === false);
  const visibleAgain = await readState();
  await page.waitForTimeout(500);
  const visibleLater = await readState();
  assert.notEqual(visibleLater.signature, visibleAgain.signature, 'Background must resume after document becomes visible');
  report.checks.push('Document resume: document.hidden=false plus visibilitychange resumed background playback.');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(100);
  const resized = await readState();
  assert.equal(resized.count, 432);
  assert.equal(resized.connected, 432);
  await page.screenshot({ path: path.join(OUT, 'profile-motion-resized.png') });
  report.checks.push('Resize: 1280x800 retained all connected motion bindings.');

  await page.evaluate(() => {
    window.__profileDetachedMotionWrites = [];
    window.__profileOriginalSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function(name, value) {
      if (this.hasAttribute?.('data-native-motion') && !this.isConnected && ['transform', 'filter'].includes(name))
        window.__profileDetachedMotionWrites.push({ name, value: String(value) });
      return window.__profileOriginalSetAttribute.call(this, name, value);
    };
  });
  const oldNodes = await page.evaluate(() => [...document.querySelectorAll('.native-profile [data-profile-background] [data-native-motion]')].length);
  assert.equal(oldNodes, 432);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-home');
  await page.waitForTimeout(300);
  const closed = await page.evaluate(() => ({
    profileBindings: document.querySelectorAll('.native-profile [data-profile-background] [data-native-motion]').length,
    detachedWrites: window.__profileDetachedMotionWrites.length,
    detachedWriteSamples: window.__profileDetachedMotionWrites.slice(0, 10)
  }));
  assert.equal(closed.profileBindings, 0, 'Closed Profile must release its DOM subtree');
  assert.equal(closed.detachedWrites, 0, 'No motion player may write transforms/filters to detached background nodes');
  report.detachedWritesAfterClose = closed;
  await page.evaluate(() => { Element.prototype.setAttribute = window.__profileOriginalSetAttribute; });
  report.checks.push('Close: removed background had no subsequent detached transform/filter writes during the 300 ms observation window.');

  await page.locator('.native-home [data-action=profile]').first().click();
  await page.waitForSelector('.native-profile [data-profile-background=bg_anim_skulls]');
  const reopened = await readState();
  assert.equal(reopened.count, 432);
  assert.equal(reopened.connected, 432);
  await page.waitForTimeout(500);
  const reopenedLater = await readState();
  assert.notEqual(reopenedLater.signature, reopened.signature, 'Reopened background must be animated');
  await page.screenshot({ path: path.join(OUT, 'profile-motion-reopened.png') });
  report.checks.push('Reopen: a fresh Profile view restored 432 connected bindings and resumed movement.');

  const devModules = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name)
    .filter(url => /\/src\/(main|ui\/(native-motion|native|profile-background|app))\.ts(?:\?|$)/.test(url)));
  report.devModules = await Promise.all([...new Set(devModules)].map(async url => ({
    path: new globalThis.URL(url).pathname,
    sha256: hash(Buffer.from(await (await page.request.get(url)).body()))
  })));
  for (const name of sourceFiles) assert.equal(hash(await readFile(path.join(ROOT, name))), sourceHashes[name], `Source changed during run: ${name}`);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = String(error);
  throw error;
} finally {
  await writeFile(path.join(OUT, 'verification.json'), JSON.stringify(report, null, 2));
  await writeFile(path.join(OUT, 'runner.mjs'), runner);
  await browser.close();
  console.log(JSON.stringify(report));
}
