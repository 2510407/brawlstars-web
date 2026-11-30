import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/claw-failures', timeout: 60000, profile: 'brawlstars.dev.profile.v1' };
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch(); let page, expectingHTTP = false;
const report = { status: 'running', checks: [], errors: [], consoleErrors: [], expectedHttpErrors: [], nativeAndroidComparison: 'unrun' };
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') (expectingHTTP && /503/.test(m.text()) ? report.expectedHttpErrors : report.consoleErrors).push(m.text()); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.evaluate(key => { const p = JSON.parse(localStorage.getItem(key)); p.trophies.shelly = 1000; localStorage.setItem(key, JSON.stringify(p)); }, CONFIG.profile);
  await page.reload(); await page.waitForSelector('.native-home'); await page.locator('[data-action=buffies]').click(); await page.waitForSelector('.native-buffies-tabs');
  const saved = () => page.evaluate(key => localStorage.getItem(key), CONFIG.profile), before = await saved();
  const confirm = async () => { await page.locator('[data-action=buffies-draw]').click(); await page.locator('[data-action=buffies-confirm-draw]').click(); };
  expectingHTTP = true; await page.route('**/assets/buffies/bundle.json', route => route.fulfill({ status: 503, body: 'injected acquisition failure' }));
  await confirm(); await page.waitForSelector('.native-buffies-notice'); assert.match(await page.locator('.native-buffies-notice').textContent(), /HTTP 503/); assert.equal(await saved(), before);
  await page.unroute('**/assets/buffies/bundle.json'); expectingHTTP = false; await page.keyboard.press('Escape');
  report.checks.push('Actor metadata HTTP503 leaves the complete profile unchanged and returns an actionable acquisition failure');
  let release, intercepted, handled;
  const waiting = new Promise(resolve => { intercepted = resolve; }), gate = new Promise(resolve => { release = resolve; }), continued = new Promise(resolve => { handled = resolve; });
  await page.route('**/assets/buffies/bundle.json', async route => { intercepted(); await gate; try { await route.continue(); } finally { handled(); } });
  await confirm(); await waiting; await page.keyboard.press('Escape'); assert.equal(await saved(), before); release(); await continued; await page.unroute('**/assets/buffies/bundle.json');
  await page.waitForTimeout(300); assert.equal(await page.locator('.native-buffies-claw').count(), 0); assert.equal(await saved(), before);
  report.checks.push('Escape during delayed preparation invalidates the request; its eventual load cannot publish a view or consume the free draw');
  await page.evaluate(key => {
    const set = Storage.prototype.setItem; window.__clawQuota = true;
    Storage.prototype.setItem = function(k, value) { if (k === key && window.__clawQuota) throw new DOMException('injected', 'QuotaExceededError'); return set.call(this, k, value); };
  }, CONFIG.profile);
  await confirm(); await page.waitForSelector('.native-buffies-notice'); assert.match(await page.locator('.native-buffies-notice').textContent(), /Could not save/); assert.equal(await saved(), before);
  await page.screenshot({ path: `${CONFIG.output}/quota.png` }); await page.evaluate(() => { window.__clawQuota = false; }); await page.keyboard.press('Escape');
  await confirm(); await page.waitForSelector('.native-buffies-claw');
  const pending = JSON.parse(await saved()).localBuffies; assert.equal(pending.draws.length, 1); assert.equal(pending.draws[0].presented, false);
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-buffies-tabs');
  const active = await page.evaluate(() => window.__brawl ? window.__brawl.assets.buffiesActors.models.faces.diagnostics.active : null); if (active !== null) assert.equal(active, 0);
  report.checks.push('Quota failure commits neither ownership nor free-pull marker; retry persists exactly one draw; Back disposes its active facial surface');
  for (const kind of ['http', 'hash']) {
    await page.reload(); await page.waitForSelector('.native-home'); await page.locator('[data-action=buffies]').click(); await page.waitForSelector('.native-buffies-tabs');
    const durable = await saved(); expectingHTTP = kind === 'http';
    await page.route('**/assets/native/buffies/presentation-text.json', route => route.fulfill({ status: kind === 'http' ? 503 : 200, contentType: 'application/json', body: '{}' }));
    await confirm(); await page.waitForSelector('.native-buffies-notice');
    assert.match(await page.locator('.native-buffies-notice').textContent(), kind === 'http' ? /HTTP 503/ : /source identity changed/);
    assert.equal(await saved(), durable);
    await page.unroute('**/assets/native/buffies/presentation-text.json'); expectingHTTP = false; await page.keyboard.press('Escape');
    await confirm(); await page.waitForSelector('.native-buffies-claw'); assert.equal(await saved(), durable); await page.keyboard.press('Escape'); await page.waitForSelector('.native-buffies-tabs');
  }
  report.checks.push('Description HTTP/hash failures retain the pending receipt and the complete profile; each retry resumes without another grant');
  const originalReceipt = JSON.parse(await saved()).localBuffies.draws[0].source;
  await page.evaluate(key => {
    const previous = Storage.prototype.setItem; window.__clawFailActionCount = 1;
    Storage.prototype.setItem = function(k, value) {
      if (k === key && window.__clawFailActionCount && JSON.parse(value).localBuffies?.draws?.[0]?.notificationCommands?.length === window.__clawFailActionCount) throw new DOMException('phase injected', 'QuotaExceededError');
      return previous.call(this, k, value);
    };
  }, CONFIG.profile);
  await confirm(); await page.waitForSelector('.native-buffies-claw'); await page.keyboard.down('Space'); await page.waitForSelector('.native-buffies-notice'); await page.keyboard.up('Space');
  assert.match(await page.locator('.native-buffies-notice').textContent(), /Could not save/);
  assert.equal(JSON.parse(await saved()).localBuffies.draws[0].notificationCommands, undefined);
  await page.evaluate(() => { window.__clawFailActionCount = 0; }); await page.keyboard.press('Escape'); await confirm(); await page.waitForSelector('.native-buffies-claw');
  await page.keyboard.down('Space'); await page.waitForSelector('[data-claw-phase="7"]'); await page.keyboard.up('Space');
  assert.deepEqual(JSON.parse(await saved()).localBuffies.draws[0].notificationCommands.map(command => command.type), [528]);
  await page.evaluate(() => { window.__clawFailActionCount = 2; }); await page.keyboard.press('Space'); await page.waitForSelector('.native-buffies-notice');
  assert.match(await page.locator('.native-buffies-notice').textContent(), /Could not save/);
  assert.deepEqual(JSON.parse(await saved()).localBuffies.draws[0].notificationCommands.map(command => command.type), [528]);
  await page.evaluate(() => { window.__clawFailActionCount = 0; }); await page.keyboard.press('Escape'); await confirm(); await page.waitForSelector('.native-buffies-claw');
  await page.keyboard.down('Space'); await page.waitForSelector('[data-claw-phase="7"]'); await page.keyboard.up('Space'); await page.keyboard.press('Space'); await page.waitForSelector('[data-claw-phase="12"]');
  const retried = JSON.parse(await saved()).localBuffies;
  assert.equal(retried.draws.length, 1); assert.equal(retried.draws[0].source, originalReceipt); assert.equal(retried.draws[0].presented, false);
  assert.deepEqual(retried.draws[0].notificationCommands.map(command => command.type), [528, 514]);
  await page.keyboard.press('Escape'); report.checks.push('Actual phase4/8 quota failures retain the last committed action; retries record528 then514 once without reroll or premature completion');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.consoleErrors, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1; if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
