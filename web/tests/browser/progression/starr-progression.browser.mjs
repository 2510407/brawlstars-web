import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/starr-progression', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], failures: [], expectedFailures: [], nativeAndroidComparison: 'unrun', scope: 'Synthetic trophy peak and supplied wallet result. No random draw, account eligibility, fallback or production server exercised.' };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true }); let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) (response.status() === 503 && response.url().endsWith('/starr_opening/data.json') ? report.expectedFailures : report.failures).push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  const seed = async (container = 0, amount = 50, type = 7) => page.evaluate(async ({ container, amount, type }) => {
    const p = await import('/src/platform/progression/progression.ts'), n = await import('/src/platform/data/native-delivery.ts');
    const a = window.__brawl.assets, s = window.__brawl.store; await a.ensureTrophyWorld(); const rows = a.trophyWorld.data.milestones;
    let ledger;
    for (let i = 1; i <= 10; i++) ledger = p.claimReward(ledger, rows, i, 85);
    for (const i of [1, 2, 3, 5, 7, 8, 9, 10]) ledger = p.acknowledgeReward(ledger, rows, i);
    s.value.progression = ledger; s.value.statistics.highestTrophies = 85; s.value.trophies.shelly = 85; s.save();
    const opening = n.encodeNativeOpening({ container: { classId: 80, index: container }, entries: [], presentation: 0, tapCount: -1, counters: [] });
    const collections = [n.encodeNativeCollection({ identifier: 0, items: [{ amount, type, data: [null, null, null, null], fields: [0, 0, 0, 0, 0, 0], flag: false }] })];
    window.__trophyStarrFixture = { opening, collections }; return structuredClone(ledger);
  }, { container, amount, type });
  const receive = () => page.evaluate(async () => { const { assets: a, store: s } = window.__brawl, f = window.__trophyStarrFixture; await s.receiveTrophyStarrDelivery(a.trophyWorld.data.milestones, 11, f.opening, f.collections); });
  const state = () => page.evaluate(() => structuredClone(window.__brawl.store.value.progression));
  const road = async () => { await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-trophies'); };
  const finish = async () => {
    for (let i = 0; i < 4; i++) await page.locator('.native-starr-input').click();
    await page.locator('.native-starr-input').click();
  };
  const before = await seed();
  await page.route('**/native/reward_doubler/ui.json', async route => {
    const data = await (await route.fetch()).json(); data.source.sourceSha256 = 'wrong'; await route.fulfill({ json: data });
  }, { times: 1 });
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /Doubler presentation belongs/);
  assert.equal(await page.evaluate(() => window.__brawl.assets.rewards), null); assert.deepEqual(await state(), before); await page.keyboard.press('Escape');
  const doublerGraph = JSON.parse(await readFile('public/assets/native/reward_doubler/ui.json', 'utf8'));
  const sprite = Object.values(doublerGraph.sprites)[0], path = sprite.tiles?.[0]?.path ?? sprite.path;
  await page.route(`**${path}`, route => route.fulfill({ status: 200, body: 'Injected invalid doubler raster', headers: { 'cache-control': 'no-store' } }), { times: 1 });
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /Doubler raster could not load/);
  assert.equal(await page.evaluate(() => window.__brawl.assets.rewards), null); assert.deepEqual(await state(), before); await page.keyboard.press('Escape');
  report.checks.push('Doubler source identity and undecodable raster block publication and preserve the ledger; clean retry recovers');
  await page.evaluate(() => { window.__starrSavedSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('Injected quota failure', 'QuotaExceededError'); }; });
  await assert.rejects(receive(), /Could not save/); assert.deepEqual(await state(), before);
  await page.evaluate(() => { Storage.prototype.setItem = window.__starrSavedSet; });
  await receive(); const granted = await state();
  assert.equal(granted.claimed.at(-1), 11); assert.equal(granted.balances.Coins, before.balances.Coins + 50);
  await receive(); assert.deepEqual(await state(), granted);
  report.checks.push('Actual ProfileStore: failed atomic commit leaves TM_11 and wallet unchanged; retry and duplicate supplied result grant exactly once');
  await page.route('**/native/starr_opening/data.json', route => route.fulfill({ status: 503, body: 'Injected source acquisition failure' }), { times: 1 });
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /HTTP 503/); assert.deepEqual(await state(), granted);
  await page.keyboard.press('Escape'); await road(); await page.waitForSelector('.native-starr-model');
  await page.locator('.native-starr-input').click();
  await page.reload(); await page.waitForSelector('.native-home'); await road(); await page.waitForSelector('.native-starr-model');
  assert.deepEqual(await state(), granted); assert.equal(await page.evaluate(() => window.__brawl.ui.starrOpeningDiagnostics.container), 'RareStar');
  await page.screenshot({ path: `${CONFIG.output}/tm11-resumed-opening.png` });
  report.checks.push('HTTP acquisition failure preserves the committed receipt; retry and reload during taps resume the same final result without new credit');
  await page.evaluate(() => document.querySelector('.native-starr-model').dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await page.waitForSelector('.native-notice'); assert.match(await page.locator('.native-notice').textContent(), /graphics context was lost/);
  assert.equal(await page.evaluate(() => window.__brawl.assets.starrDrop.diagnostics.active), 0); assert.deepEqual(await state(), granted);
  await page.keyboard.press('Escape'); await road(); await page.waitForSelector('.native-starr-model');
  await page.evaluate(() => { window.__starrSavedSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('Injected quota failure', 'QuotaExceededError'); }; });
  await finish(); await page.waitForSelector('.native-trophy-notice'); assert.match(await page.locator('.native-trophy-notice').textContent(), /Could not save/);
  assert.equal((await state()).nativeDeliveries[0].stage, 'opening');
  await page.evaluate(() => { Storage.prototype.setItem = window.__starrSavedSet; });
  await page.keyboard.press('Escape');
  await page.locator('[data-milestone="11"]').click(); await page.waitForSelector('.native-starr-model'); await finish();
  await page.waitForSelector('.native-reward');
  assert.equal((await state()).nativeDeliveries[0].stage, 'rewards');
  assert.equal(await page.evaluate(() => window.__brawl.assets.starrDrop.diagnostics.active), 0);
  report.checks.push('Context loss disposes the 3D instance; opening acknowledgement quota failure remains resumable and successful retry reaches the original coin reveal');
  await page.reload(); await page.waitForSelector('.native-home'); await road(); await page.waitForSelector('.native-reward');
  assert.equal(await page.locator('.native-starr-opening').count(), 0); assert.match(await page.locator('.native-reward').textContent(), /50/);
  await page.screenshot({ path: `${CONFIG.output}/tm11-resumed-reward.png` });
  await page.keyboard.press('Enter'); await page.waitForSelector('.native-reward', { state: 'detached' });
  assert.equal((await state()).nativeDeliveries[0].stage, 'done');
  await page.locator('[data-milestone="12"]').click(); await page.waitForSelector('.native-reward');
  assert.equal((await state()).claimed.at(-1), 12); assert.equal((await state()).balances.Coins, before.balances.Coins + 1050);
  await page.keyboard.press('Enter'); await page.waitForSelector('.native-reward', { state: 'detached' });
  await page.reload(); await page.waitForSelector('.native-home'); await road();
  assert.equal(await page.locator('.native-reward,.native-starr-opening').count(), 0);
  report.checks.push('Reload at reveal skips opening and retains original quantity; acknowledgement unlocks TM_12 and a final reload repeats neither grant nor presentation');
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 844, height: 390 });
  for (const [container, amount, type, currency] of [[0, 20, 25, 'Bling'], [1, 100, 7, 'Coins'], [2, 100, 24, 'PowerPoints'], [3, 500, 7, 'Coins'], [0, 100, 2, 'TokenDoubler'], [1, 200, 2, 'TokenDoubler'], [2, 500, 2, 'TokenDoubler']]) {
    const baseline = await seed(container, amount, type); await receive(); await road(); await page.waitForSelector('.native-starr-model');
    await page.touchscreen.tap(422, 195); for (let tap = 1; tap < 4; tap++) await page.locator('.native-starr-input').click();
    assert.equal(await page.evaluate(() => window.__brawl.ui.starrOpeningDiagnostics.ready), true);
    await page.screenshot({ path: `${CONFIG.output}/container-${container}-${currency}.png` });
    await page.locator('.native-starr-input').click(); await page.waitForSelector('.native-reward');
    if (currency === 'TokenDoubler') {
      assert.equal((await state()).tokenDoublers, amount); assert.deepEqual((await state()).balances, baseline.balances);
      await page.waitForFunction(() => document.querySelector('.native-reward')?.textContent.includes('XP DOUBLERS'));
      assert.match(await page.locator('.native-reward').textContent(), /XP DOUBLERS/);
      assert.equal(await page.locator('[data-native-path="gatcha_screen_coindoubler/doubler_animation/txt"]').textContent(), `+ ${amount}`);
      await page.screenshot({ path: `${CONFIG.output}/doubler-${amount}-reveal.png` });
      await page.reload(); await page.waitForSelector('.native-home'); await road(); await page.waitForSelector('.native-reward');
      assert.equal((await state()).tokenDoublers, amount); assert.deepEqual((await state()).balances, baseline.balances);
    } else assert.equal((await state()).balances[currency], baseline.balances[currency] + amount);
    await page.keyboard.press('Enter'); await page.waitForSelector('.native-reward', { state: 'detached' }); await page.keyboard.press('Escape');
  }
  report.checks.push('Four source rarities, all three direct wallet currencies and100/200/500 XP-doubler counters traverse touch opening, original reveal, reload and acknowledgement at844×390');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); assert.equal(report.expectedFailures.length, 1); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures })); }
