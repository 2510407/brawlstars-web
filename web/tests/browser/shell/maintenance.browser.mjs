import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { assertCompiledEntry } from '../../support/compiled-entry.mjs';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/maintenance';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const report = { status: 'running', checks: [], errors: [] };
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.addInitScript(() => {
    window.__opened = [];
    window.open = (...args) => { window.__opened.push(args); return null; };
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__failWrites && key.startsWith('brawlstars.dev.')) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  });
  await page.goto(url); await page.locator('.native-home').waitFor();
  report.bundle = await assertCompiledEntry(page);
  await page.locator('[data-action="menu"]').click();
  await page.locator('.native-nav-menu[data-animation="idle"]').waitFor();
  for (const section of ['support', 'scid']) {
    const action = `.native-nav-menu [data-action="navigation-unavailable:${section}"]`;
    const count = await page.evaluate(() => window.__opened.length);
    await page.locator(action).click();
    assert.equal(await page.evaluate(() => window.__opened.length), count + 1);
    assert.deepEqual(await page.evaluate(() => window.__opened.at(-1)), ['https://sonrevenge.lol/', '_blank', 'noopener,noreferrer']);
    await page.locator('.native-nav-menu').waitFor();
  }
  report.checks.push('The actual lobby menu Help and Support and Supercell ID controls both open the project website');
  await page.locator('.native-nav-menu [data-action="settings"]').click();
  await page.locator('.native-settings').waitFor();
  for (const key of ['button_terms', 'button_privacy', 'button_parentsguide', 'button_faq', 'button_sc_id']) {
    const count = await page.evaluate(() => window.__opened.length);
    await page.locator(`[data-action="settings-unavailable:${key}"]`).click();
    assert.equal(await page.evaluate(() => window.__opened.length), count + 1);
    assert.deepEqual(await page.evaluate(() => window.__opened.at(-1)), ['https://sonrevenge.lol/', '_blank', 'noopener,noreferrer']);
    assert.equal(await page.locator('.native-settings').count(), 1);
  }
  report.checks.push('All five formerly external settings controls open the project website');
  for (const key of ['button_language', 'button_country', 'button_receipts']) {
    const opened = await page.evaluate(() => window.__opened.length);
    await page.locator(`[data-action="settings-unavailable:${key}"]`).click();
    await page.locator('.native-trophy-notice').waitFor();
    assert.equal(await page.evaluate(() => window.__opened.length), opened);
    await page.keyboard.press('Escape');
    await page.locator('.native-settings').waitFor();
  }
  report.checks.push('Language, country and receipts remain local information instead of opening a website');
  await page.locator('[data-action="social-settings"]').click();
  await page.locator('.native-social-settings').waitFor();
  const before = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).social));
  await page.locator('[data-action="social-toggle:muteChat"]').click();
  await page.evaluate(() => { window.__failWrites = true; });
  await page.locator('[data-action="social-confirm"]').click();
  await page.locator('[data-social-save-error]').waitFor();
  assert.equal(await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).social)), before);
  await page.evaluate(() => { window.__failWrites = false; });
  await page.locator('[data-action="social-confirm"]').click();
  await page.locator('.native-social-settings').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')).social.muteChat), !JSON.parse(before).muteChat);
  report.checks.push('Social settings preserve the active profile and editable draft on quota failure, then retry successfully');
  await page.keyboard.press('Escape');
  await page.locator('[data-action="friends"]').click();
  await page.locator('.native-friends').waitFor();
  await page.locator('[data-action="friend-add"]').click();
  await page.locator('#friend-id').fill('#Q0V2L8');
  await page.evaluate(() => { window.__failWrites = true; });
  await page.locator('#friend-id').press('Enter');
  assert.match(await page.locator('[data-native-path="friends_add_with_id/error"]').textContent(), /Could not save/);
  assert.equal(await page.locator('#friend-id').inputValue(), '#Q0V2L8');
  await page.evaluate(() => { window.__failWrites = false; });
  await page.locator('#friend-id').press('Enter');
  await page.locator('.native-friend-input').waitFor({ state: 'detached' });
  assert.match(await page.locator('.native-friends').innerText(), /StuntDouble/);
  report.checks.push('Friend addition keeps its input on failed storage and returns to the updated list after retry');
  await page.keyboard.press('Escape');
  await page.locator('.native-home').waitFor();
  await page.locator('.native-home [data-action="shop"]').click();
  await page.locator('.native-shop').waitFor();
  const opened = await page.evaluate(() => window.__opened.length);
  await page.locator('.native-shop [data-action="shop-info:values"]').click();
  assert.equal(await page.evaluate(() => window.__opened.length), opened + 1);
  assert.deepEqual(await page.evaluate(() => window.__opened.at(-1)), ['https://sonrevenge.lol/', '_blank', 'noopener,noreferrer']);
  assert.equal(await page.locator('.native-shop').count(), 1);
  assert.equal(await page.evaluate(() => window.__opened.length), 8);
  report.checks.push('Shop Value List uses the project website; all eight former Supercell link routes are covered');
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  await page?.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
