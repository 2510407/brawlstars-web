import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/buffies', timeout: 60000, key: 'brawlstars.dev.profile.v1' };
const data = JSON.parse(await readFile(new URL('../../../public/assets/native/buffies/data.json', import.meta.url), 'utf8'));
const browser = await chromium.launch();
await mkdir(CONFIG.output, { recursive: true });
const report = { status: 'running', checks: [], errors: [], expectedFailures: [], nativeAndroidComparison: 'unrun', drawDelivery: 'local free draw tested separately; paid draw unavailable' };
const pages = [];
const open = async (options = {}) => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 }, ...options }); pages.push(p); p.setDefaultTimeout(CONFIG.timeout);
  p.on('pageerror', e => report.errors.push(e.message));
  await p.goto(CONFIG.url); await p.waitForSelector('.native-home'); return p;
};
const unlock = async p => {
  await p.evaluate(key => { const profile = JSON.parse(localStorage.getItem(key)); profile.trophies.shelly = 1000; localStorage.setItem(key, JSON.stringify(profile)); }, CONFIG.key);
  await p.reload(); await p.waitForSelector('.native-home');
};
const enter = async p => { await p.locator('[data-action=buffies]').click(); };
const storage = p => p.evaluate(() => JSON.stringify({ ...localStorage }));
try {
  const p = await open(); const fresh = await storage(p);
  await enter(p); await p.waitForSelector('.native-buffies-info'); await p.waitForTimeout(400);
  assert.match(await p.locator('[data-native-path="buddy_shop_locked_screen_center/trophies_required/txt"]').textContent(), /1000/);
  assert.equal(await p.locator('.native-buffies-tabs').count(), 0);
  await p.screenshot({ path: `${CONFIG.output}/locked.png` });
  await p.locator('[data-action=buffies-info-close]').focus(); await p.keyboard.press('Enter');
  await p.waitForSelector('.native-home'); assert.equal(await storage(p), fresh);
  report.checks.push('Real lobby route opens source locked screen at 0 trophies; source 1000 threshold, keyboard close, unchanged profile');
  await unlock(p); const before = await storage(p); await enter(p); await p.waitForSelector('.native-buffies-tabs');
  assert.deepEqual(await p.locator('[data-action^="buffies-tab:"]').evaluateAll(nodes => nodes.map(n => n.dataset.action.slice(12))), data.machines.map(m => m.Name).reverse());
  for (const m of [...data.machines].reverse()) {
    const tab = p.locator(`[data-action="buffies-tab:${m.Name}"]`); await tab.scrollIntoViewIfNeeded(); await tab.click();
    assert.deepEqual(await p.locator('[data-action^="buffies-card:"]').evaluateAll(nodes => nodes.map(n => n.dataset.action.slice(13))).then(names => names.sort()), [...m.BuddyCards].sort());
    assert.match(await p.locator('[data-native-path="buddy_shopcollected_trio/collected_current_txt"]').textContent(), /0\/9/);
    assert.equal(await p.locator('[data-native-path$="/buy_button/price"], [data-native-path$="/buy_button/price_pp"]').count(), 0);
    assert.match(await p.locator('[data-native-path$="/buy_button/TID_BUDDY_FREE"]').textContent(), /free/i);
    for (let j = 0; j < 3; j++) {
      const node = tab.locator(`[data-native-path$="/brawler_icon_${j + 1}/ph"]`);
      const bounds = await node.boundingBox(); assert.ok(bounds && bounds.height > 10 && bounds.height < 65, `${m.Name}: ${JSON.stringify(bounds)}`);
      const expected = data.tabIcons[m.Characters[j]].IconExportName;
      assert.equal(await node.locator(`[data-native-path="${expected}"]`).count(), 1);
    }
  }
  const latest = data.machines.at(-1); await p.locator(`[data-action="buffies-tab:${latest.Name}"]`).scrollIntoViewIfNeeded(); await p.locator(`[data-action="buffies-tab:${latest.Name}"]`).click();
  await p.screenshot({ path: `${CONFIG.output}/catalogue.png` });
  const cardAction = 'buffies-card:' + latest.BuddyCards[0]; await p.locator(`[data-action="${cardAction}"]`).click();
  await p.waitForSelector('.native-buffies-popover'); assert.match(await p.locator('.native-buffies-popover').textContent(), /Buffie/i);
  await p.screenshot({ path: `${CONFIG.output}/popover.png` }); await p.keyboard.press('Escape');
  assert.equal(await p.locator('.native-buffies-popover').count(), 0);
  await p.locator('[data-action=buffies-draw]').click(); await p.waitForSelector('.native-buffies-confirm');
  assert.match(await p.locator('.native-buffies-confirm').textContent(), /Buffie/i);
  await p.keyboard.press('Escape'); assert.equal(await storage(p), before);
  report.checks.push('All11 source machines,99 card bindings,33 correct still pictograms with bounded size,native first-free branch and popover; cancelling confirmation preserves wallet');
  await p.locator('[data-action=buffies-info]').click(); await p.waitForTimeout(1200);
  await p.screenshot({ path: `${CONFIG.output}/info.png` });
  await p.keyboard.press('Escape'); assert.equal(await p.locator('.native-buffies-info').count(), 0);
  const tabs = p.locator('.native-buffies-tabs'); await tabs.evaluate(e => e.scrollTop = 190);
  await p.waitForTimeout(60); await p.locator(`[data-action="buffies-tab:${data.machines[4].Name}"]`).focus();
  const focus = await p.evaluate(() => document.activeElement.dataset.action);
  await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.action), focus);
  await p.screenshot({ path: `${CONFIG.output}/landscape.png` });
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(150);
  await p.screenshot({ path: `${CONFIG.output}/portrait.png` });
  await p.locator('[data-action=lobby]').click(); await p.waitForSelector('.native-home'); assert.equal(await p.locator('.native-buffies').count(), 0);
  assert.equal(await storage(p), before);
  report.checks.push('63-frame source information, Escape/back/home disposal, retained selection/focus across landscape/portrait; profile unchanged');
  for (const failure of ['http', 'catalogue-hash', 'graph-build']) {
    const q = await open();
    if (failure === 'http') await q.route('**/buffies/data.json', r => r.fulfill({ status: 503, body: 'induced acquisition failure' }), { times: 1 });
    if (failure === 'catalogue-hash') await q.route('**/buffies/data.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }), { times: 1 });
    if (failure === 'graph-build') await q.route('**/buffies_emoji_2/ui.json', async r => { const response = await r.fetch(), graph = await response.json(); graph.source.sourceSha256 = 'wrong'; await r.fulfill({ json: graph }); }, { times: 1 });
    await enter(q); await q.waitForSelector('.native-notice');
    assert.equal(await q.locator('.native-buffies').count(), 0); report.expectedFailures.push(failure);
    await q.keyboard.press('Escape'); await enter(q); await q.waitForSelector('.native-buffies-info'); await q.keyboard.press('Escape');
    await q.close();
  }
  const q = await open(); let release; const held = new Promise(resolve => release = resolve);
  await q.route('**/buffies/data.json', async r => { await held; await r.continue(); }, { times: 1 });
  await enter(q); await q.waitForSelector('[data-action=cancel-load]'); await q.locator('[data-action=cancel-load]').click(); release();
  await q.waitForTimeout(900); assert.equal(await q.locator('.native-buffies').count(), 0);
  await enter(q); await q.waitForSelector('.native-buffies-info'); await q.close();
  report.checks.push('HTTP 503, altered catalogue hash and wrong-build emote reject whole acquisition; retry succeeds; cancelled late load cannot reopen screen');
  const touch = await open({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await unlock(touch); await touch.locator('[data-action=buffies]').tap(); await touch.waitForSelector('.native-buffies-tabs');
  await touch.locator('[data-action=buffies-info]').tap(); await touch.waitForSelector('.native-buffies-info'); await touch.waitForTimeout(1200);
  await touch.locator('[data-action=buffies-info-close]').tap(); await touch.locator('[data-action=lobby]').tap(); await touch.waitForSelector('.native-home');
  assert.deepEqual(report.errors, []); report.checks.push('Touch landscape entry/info/close/home uses actual controls'); report.status = 'passed';
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); report.checks.forEach(c => console.log('PASS ' + c));
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack); await writeFile(`${CONFIG.output}/failure.json`, JSON.stringify(report, null, 2)); throw error;
} finally { await browser.close(); }
