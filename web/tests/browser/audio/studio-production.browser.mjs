import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_PRODUCTION_URL ?? 'http://127.0.0.1:4173', output: 'test-results/studio-production', timeout: 120000, spawnSettleMs: 1500, attackFrames: 32868 };
const report = { status: 'running', checks: [], errors: [], failures: [], scope: 'Compiled dist without the development bridge. Actual lobby/play/attack/pause/exit input; other local bots are uncontrolled. Verifies bundled worklet loading, not native Android audio.' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript(() => {
    localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: '8bit', mode: 'GemGrab', name: 'Production source' }));
    window.__productionQuantum = []; window.__productionStarts = []; window.__productionActive = new Set();
    const Worklet = AudioWorkletNode;
    window.AudioWorkletNode = class extends Worklet {
      constructor(...args) {
        super(...args); this.port.addEventListener('message', event => window.__productionQuantum.push(event.data)); this.port.start();
      }
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.__productionStarts.push({ frames: this.buffer?.length, channels: this.buffer?.numberOfChannels, sampleRate: this.buffer?.sampleRate });
      window.__productionActive.add(this); this.addEventListener('ended', () => window.__productionActive.delete(this), { once: true }); return start.apply(this, args);
    };
  });
  page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout); page.on('pageerror', error => report.errors.push(error.message)); page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home'); assert.equal(await page.evaluate(() => typeof window.__brawl), 'undefined');
  report.checks.push('Compiled lobby starts without the development bridge');
  await page.locator('[data-action=play]').click(); await page.waitForFunction(() => document.querySelector('.match-screen') || document.querySelector('dialog[open]'));
  assert.equal(await page.locator('dialog[open]').count(), 0, await page.locator('body').innerText()); await page.waitForSelector('.match-screen');
  await page.waitForSelector('.native-battle-intro', { state: 'hidden' });
  const quantum = await page.evaluate(() => window.__productionQuantum); assert.ok(quantum.some(v => Number.isSafeInteger(v.frames) && v.frames >= 64 && v.sampleRate === 48000));
  report.checks.push({ name: 'Production-bundled worklet loads and measures the real browser mix block before battle entry', observations: quantum });
  await page.waitForTimeout(CONFIG.spawnSettleMs);
  report.checks.push({ name: 'Allow the existing local spawn weapon cooldown to expire before one zero-delay click', elapsedWallMs: CONFIG.spawnSettleMs, source: 'web/src/game/core/match.ts constructor: cooldown 0.5 in GemGrab' });
  await page.evaluate(() => { window.__productionStarts = []; }); await page.mouse.click(800, 280, { delay: 0 });
  await page.waitForFunction(frames => window.__productionStarts.some(v => v.frames === frames), CONFIG.attackFrames);
  report.checks.push({ name: 'Real attack input is followed by actual source Studio PCM playback in compiled battle', observations: await page.evaluate(() => window.__productionStarts) });
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog[open]'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
  await page.waitForFunction(() => window.__productionActive.size === 0); report.checks.push('Production pause/exit returns to lobby and leaves no active Studio sources');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed'; console.log('PASS compiled Studio worklet, actual source PCM attack, pause/exit, no development bridge or uncaught errors');
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); await page?.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); }
