import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/profile-save';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
let page;
const report = { status: 'running', errors: [] };
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__failMatchSave && key === 'brawlstars.dev.profile.v1') throw new DOMException('Quota exceeded', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  });
  await page.goto(base);
  await page.locator('.native-home').waitFor();
  await page.locator('[data-action=play]').click();
  await page.locator('.match-screen').waitFor();
  await page.waitForFunction(() => window.__brawl?.match && !window.__brawl.ui.combatIntro);
  const before = await page.evaluate(() => JSON.stringify(window.__brawl.store.value));
  await page.evaluate(() => {
    window.__failMatchSave = true;
    const match = window.__brawl.match;
    match.finish(match.player.team, true, 1);
  });
  await page.locator('.native-notice').waitFor();
  assert.match(await page.locator('.native-notice').innerText(), /COULD NOT SAVE/);
  assert.equal(await page.evaluate(() => JSON.stringify(window.__brawl.store.value)), before);
  await page.evaluate(() => { window.__failMatchSave = false; });
  await page.locator('.native-notice [data-action=close]').first().click();
  assert.ok(await page.locator('.native-results').isVisible());
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
  report.checks = ['A failed match save displays a warning, preserves the profile and leaves the results screen usable.'];
} catch (error) {
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  await page?.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
