import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/home-resource-audio', timeout: 60000 };
const manifest = JSON.parse(await readFile('public/assets/audio/native/manifest.json', 'utf8'));
const report = { status: 'running', checks: [], errors: [], scope: 'Browser schedules the source open/close files and event volumes;physical speaker output and complete native mixer/pitch behavior are unrun.' };
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch();
try {
  const page = await browser.newPage(); page.setDefaultTimeout(CONFIG.timeout); page.on('pageerror', e => report.errors.push(e.message));
  await page.addInitScript(() => { const play = HTMLMediaElement.prototype.play; window.__resourceAudioCalls = []; HTMLMediaElement.prototype.play = function() { window.__resourceAudioCalls.push({ src: this.currentSrc || this.src, volume: this.volume }); return play.call(this); }; });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.locator('[data-action="home-resource:PowerPoints"]').click(); await page.waitForSelector('.native-home-resource-popover'); await page.keyboard.press('Escape');
  const volume = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).volume);
  const calls = await page.evaluate(() => window.__resourceAudioCalls);
  for (const name of ['Bubble_Popup_Menu_In', 'Bubble_Popup_Menu_Out']) {
    const binding = manifest.sounds[name]; assert.ok(binding);
    const call = calls.find(c => c.src.endsWith(binding.path)); assert.ok(call, name);
    assert.ok(Math.abs(call.volume - volume * binding.volume) < 1e-9); report.checks.push({ name, path: binding.path, sourceVolume: binding.volume, scheduledVolume: call.volume });
  }
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
