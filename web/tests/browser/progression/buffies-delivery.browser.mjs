import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/buffies-delivery', timeout: 60000,
  path: '/assets/native/buffies/delivery.json', storageKey: 'brawlstars.dev.profile.v1', manifestSha: '4defddc0b83dccb024bee0003713f76b114015867985398eadc9a3b4332c9682' };
const fixture = JSON.parse(await readFile(new URL('../../../../research/native/buffies-delivery/codec-fixtures.json', import.meta.url), 'utf8'));
const raw = await readFile(new URL('../../../public/assets/native/buffies/delivery.json', import.meta.url));
assert.equal(createHash('sha256').update(raw).digest('hex'), CONFIG.manifestSha);
const browser = await chromium.launch(); await mkdir(CONFIG.output, { recursive: true });
const report = { status: 'running', checks: [], errors: [], compiled: false, automaticResultProvider: 'unimplemented', resultPresentation: 'unimplemented', ownershipAttribution: 'unimplemented', androidComparison: 'unrun' };
let page;
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  report.compiled = !(await page.evaluate(() => !!window.__brawl));
  if (!report.compiled) {
    let requests = 0;
    await page.route('**' + CONFIG.path, route => { requests++; return route.fulfill({ status: 503, body: 'unavailable' }); });
    const failure = await page.evaluate(async () => {
      const assets = window.__brawl.assets;
      try { await assets.ensureBuffiesDelivery(); return null; } catch (error) { return { message: error.message, committed: assets.buffiesDelivery }; }
    });
    assert.match(failure.message, /HTTP 503/); assert.equal(failure.committed, null); assert.equal(requests, 1);
    await page.unroute('**' + CONFIG.path);
    await page.route('**' + CONFIG.path, route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    const changed = await page.evaluate(async () => {
      const assets = window.__brawl.assets;
      try { await assets.ensureBuffiesDelivery(); return null; } catch (error) { return { message: error.message, committed: assets.buffiesDelivery }; }
    });
    assert.match(changed.message, /bytes have changed/); assert.equal(changed.committed, null);
    await page.unroute('**' + CONFIG.path); requests = 0;
    await page.route('**' + CONFIG.path, async route => { requests++; await route.continue(); });
    const acquired = await page.evaluate(async () => {
      const assets = window.__brawl.assets, [a, b] = await Promise.all([assets.ensureBuffiesDelivery(), assets.ensureBuffiesDelivery()]);
      return { same: a === b, cards: a.cards.length, skins: a.skins.length, machines: a.machines.length };
    });
    assert.deepEqual(acquired, { same: true, cards: 99, skins: 132, machines: 11 }); assert.equal(requests, 1);
    report.checks.push('Real loader rejects HTTP503 and changed bytes atomically; retry/concurrent acquisition publishes one pinned99-card/132-skin/11-machine catalogue');
    const receipt = await page.evaluate(async hex => {
      const { store, assets } = window.__brawl, before = structuredClone(store.value);
      const bytes = new Uint8Array(hex.match(/../g).map(pair => parseInt(pair, 16)));
      const receiving = store.receiveBuffiesNotification(assets.buffiesDelivery, bytes); bytes.fill(255); await receiving;
      const saved = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')), after = structuredClone(store.value);
      const sources = saved.buffiesInbox.notifications; delete before.buffiesInbox; delete after.buffiesInbox;
      return { sameAccount: JSON.stringify(before) === JSON.stringify(after), sources };
    }, fixture.notifications[0].hex);
    assert.equal(receipt.sameAccount, true); assert.deepEqual(receipt.sources, [fixture.notifications[0].hex]);
    const persisted = await page.evaluate(key => localStorage.getItem(key), CONFIG.storageKey);
    await page.evaluate(async hex => { const { store, assets } = window.__brawl; await store.receiveBuffiesNotification(assets.buffiesDelivery, new Uint8Array(hex.match(/../g).map(pair => parseInt(pair, 16)))); }, fixture.notifications[0].hex);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), CONFIG.storageKey), persisted);
    report.checks.push('Real ProfileStore owns the incoming buffer, persists the raw notification once and changes no resources,ownership,free marker,trophies or statistics');
  } else {
    await page.evaluate(({ key, hex }) => {
      const saved = JSON.parse(localStorage.getItem(key));
      saved.buffiesInbox = { version: 1, build: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', notifications: [hex] };
      localStorage.setItem(key, JSON.stringify(saved));
    }, { key: CONFIG.storageKey, hex: fixture.notifications[0].hex });
    report.checks.push('Compiled app has no development bridge; reload uses a saved original-ARM64 fixture,not a live account delivery');
  }
  await page.reload(); await page.waitForSelector('.native-home');
  const restored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).buffiesInbox.notifications, CONFIG.storageKey);
  assert.deepEqual(restored, [fixture.notifications[0].hex]);
  const profile = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), CONFIG.storageKey);
  profile.trophies.shelly = 1000;
  await page.evaluate(({ key, profile }) => localStorage.setItem(key, JSON.stringify(profile)), { key: CONFIG.storageKey, profile });
  await page.reload(); await page.waitForSelector('.native-home');
  await page.locator('[data-action=buffies]').click(); await page.waitForSelector('.native-buffies-tabs');
  assert.equal(await page.locator('[data-action^="buffies-tab:"]').count(), 11);
  await page.screenshot({ path: `${CONFIG.output}/preserved-catalogue.png` });
  await page.keyboard.press('Escape'); await page.waitForSelector('.native-home');
  await page.reload(); await page.waitForSelector('.native-home');
  const kept = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), CONFIG.storageKey);
  assert.deepEqual(kept.buffiesInbox.notifications, [fixture.notifications[0].hex]);
  assert.deepEqual(kept.progression, profile.progression);
  report.checks.push('Saved notification survives reload and ordinary Buffies/back navigation; all11 tabs remain usable and balances are unchanged. Result presentation is still pending');
  assert.deepEqual(report.errors, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
} finally {
  await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report, null, 2));
}
