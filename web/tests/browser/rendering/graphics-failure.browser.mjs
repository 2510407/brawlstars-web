import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5191';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/graphics-failure';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const report = { status: 'running', base, runnerSha256: sha(await readFile(new URL(import.meta.url))),
  scenarios: [], errors: [], failedResponses: [], limits: ['Controlled WEBGL_lose_context failure handling; not native-device parity or a GPU memory/performance measurement.'] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
let releaseLayout;
try {
  for (const scenario of ['active-training', 'pending-training']) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(response.url()); });
    await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, selected: 'colt', sound: false, music: false })));
    await page.goto(base); await page.waitForSelector('.native-home');
    const entry = await page.locator('script[type=module][src]').first().getAttribute('src');
    const bundle = { path: entry, sha256: sha(await (await page.request.get(new URL(entry, base).href)).body()) };
    if (process.env.BRAWL_EXPECTED_SHA) assert.equal(bundle.sha256, process.env.BRAWL_EXPECTED_SHA);
    if (report.bundle) assert.deepEqual(bundle, report.bundle); else report.bundle = bundle;
    const profile = () => page.evaluate(() => { const p = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')); return { selected: p.selected, trophies: p.trophies, progression: p.progression }; });
    const before = await profile();
    let held, gate;
    if (scenario === 'pending-training') {
      held = new Promise(resolve => { gate = resolve; });
      const blocked = new Promise(resolve => { releaseLayout = resolve; });
      await page.route('**/assets/native/training_ground_layout/**', async route => { gate(); await blocked; await route.continue(); }, { times: 1 });
    }
    await page.locator('[data-action=brawlers]').click();
    await page.locator('#brawler-search').fill('shelly');
    await page.locator('.native-brawler-card[data-value=shelly]').click();
    await page.locator('[data-action=toggle-try-popover]').click();
    await page.locator('[data-action=training-brawler]').click();
    if (held) await held;
    else {
      await page.waitForSelector('.match-screen');
      await page.waitForFunction(() => document.querySelectorAll('[data-training-target-id]').length === 4);
    }
    const supported = await page.evaluate(() => {
      const gl = document.querySelector('#game').getContext('webgl2');
      const extension = gl.getExtension('WEBGL_lose_context');
      if (!extension) return false;
      extension.loseContext(); return true;
    });
    assert.equal(supported, true, 'The test must exercise real context loss');
    await page.waitForSelector('.error-screen');
    assert.match(await page.locator('.error-screen').innerText(), /graphics context was lost/);
    releaseLayout?.(); releaseLayout = null;
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('.match-screen, [data-training-target-id], .native-training-controls, .combat-intro').count(), 0);
    assert.equal(await page.locator('#labels > *').count(), 0);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await page.keyboard.press('Escape'); await page.keyboard.press('Space');
    assert.equal(await page.locator('.error-screen').count(), 1);
    assert.deepEqual(await profile(), before);
    await page.screenshot({ path: `${output}/${scenario}.png` });
    if (scenario === 'active-training') {
      await page.locator('[data-action=reload]').click();
      await page.waitForSelector('.native-home');
      assert.deepEqual(await profile(), before);
    }
    report.scenarios.push({ scenario, labelsRemoved: true, matchAbsent: true, failureRetained: true, profileUnchanged: true, reloadChecked: scenario === 'active-training' });
    await context.close();
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error); throw error;
} finally {
  releaseLayout?.();
  await browser.close();
  await writeFile(output + '/runner.mjs', await readFile(new URL(import.meta.url)));
  await writeFile(output + '/verification.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
