import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const out = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'web/test-results/mode-duration-dev'));
const source = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const names = ['game/modes/mode-duration.ts', 'game/core/match.ts', 'game/core/config.ts', 'game/modes/brawl-ball.ts'];
const sources = Object.fromEntries(await Promise.all(names.map(async name => [name, hash(await readFile(path.join(source, name)))])));
const runner = await readFile(import.meta.filename);
const data = JSON.parse(await readFile(path.join(ROOT, 'web/public/assets/game-data.json'), 'utf8'));
const arena = data.maps.find(m => m.GameModeVariation === 'Showdown').Name;
const report = { status: 'running', base, sources, runnerSha256: hash(runner), checks: [], errors: [], failedResponses: [],
  limits: ['Production route checks rendered Showdown HUD, resize and pause. Boundary stepping is available only on DEV; original ARM64 nominal conversion and simulation tests are separate evidence.', 'Exact native final-tick and overtime policies are not claimed.'] };
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(90000);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.failedResponses.push(`${r.status()} ${r.url()}`); });
  await page.addInitScript(arena => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({version:1,selected:'shelly',mode:'Showdown',arena,sound:false,music:false})), arena);
  await page.goto(base);
  await page.waitForSelector('.native-home');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).mode), 'Showdown');
  await page.locator('[data-action=play]').click();
  await page.waitForSelector('.match-screen .native-match-hud svg');
  assert.equal(await page.locator('.native-match-timer').isVisible(), false);
  assert.match(await page.locator('.native-match-scores').textContent(), /Brawlers left:/);
  await page.screenshot({ path: path.join(out, 'showdown-1600x900.png') });
  await page.locator('[data-action=pause]').click();
  await page.waitForSelector('dialog[open]');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: path.join(out, 'showdown-paused-1280x800.png') });
  assert.equal(await page.locator('dialog[open]').count(), 1);
  report.checks.push('Real Showdown entry renders the source survival HUD without a countdown; pause survives resize.');
  report.instrumented = await page.evaluate(() => !!window.__brawl);
  if (report.instrumented) {
    report.boundaries = await page.evaluate(() => {
      const match = window.__brawl.match;
      for (const f of match.fighters) Object.assign(f, { cooldown: Infinity, nextThink: Infinity, shield: 1e9, path: [] });
      const limit = match.timeLimit;
      match.time = 210 - 1 / 60; match.step(1 / 30);
      const oldBoundary = { time: match.time, ended: !!match.result, alive: match.alive.length };
      match.time = 800 - 1 / 60; match.step(1 / 30);
      return { limit, oldBoundary, newBoundary: { time: match.time, ended: !!match.result } };
    });
    assert.equal(report.boundaries.limit, 800);
    assert.equal(report.boundaries.oldBoundary.ended, false);
    assert.ok(report.boundaries.oldBoundary.time > 210);
    assert.equal(report.boundaries.newBoundary.ended, true);
    report.checks.push('Actual DEV Match survives the old 210-second boundary and ends at the source nominal 800-second horizon.');
  }
  const entry = await page.evaluate(() => [...document.scripts].map(s => s.src).find(src => /\/assets\/index-[^/]+\.js$/.test(src)));
  report.bundle = entry ? { path: new URL(entry).pathname, sha256: hash(await (await page.request.get(entry)).body()) } : null;
  if (process.env.BRAWL_BUNDLE_SHA) assert.equal(report.bundle?.sha256, process.env.BRAWL_BUNDLE_SHA);
  for (const name of names) assert.equal(hash(await readFile(path.join(source, name))), sources[name]);
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); throw error; }
finally {
  await writeFile(path.join(out, 'verification.json'), JSON.stringify(report, null, 2));
  await writeFile(path.join(out, 'runner.mjs'), runner);
  await browser.close();
  console.log(JSON.stringify(report));
}
