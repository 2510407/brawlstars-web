import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/rewards', timeout: 60000 };
const report = { status: 'running', checks: [], errors: [], failures: [], expectedFailures: [], nativeAndroidComparison: 'unrun', randomDraws: 'unimplemented' };
await mkdir(CONFIG.output, { recursive: true }); const browser = await chromium.launch({ headless: true }); let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) (r.status() === 500 && r.url().endsWith('/rewards/data.json') ? report.expectedFailures : report.failures).push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.evaluate(() => { const s = window.__brawl.store; s.value.statistics.highestTrophies = 15; s.value.trophies.shelly = 15; s.save(); });
  await page.route('**/assets/native/rewards/data.json', r => r.fulfill({ status: 500, body: 'fixture' }), { times: 1 });
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /HTTP 500/); assert.equal(await page.locator('.native-trophies').count(), 0); await page.keyboard.press('Escape');
  const wrong = JSON.parse(await readFile('public/assets/native/rewards/data.json', 'utf8')); wrong.creditsFrames[0].max = 49;
  await page.route('**/assets/native/rewards/data.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(wrong) }), { times: 1 });
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-notice');
  assert.match(await page.locator('.native-notice').textContent(), /thresholds are invalid/); await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => window.__brawl.store.value.progression.claimed), []);
  report.checks.push('Reward HTTP/schema failures block route publication and all grants; clean retry recovers');
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('[data-milestone="1"]');
  await page.locator('[data-milestone="1"]').click(); await page.waitForSelector('.native-reward');
  await page.waitForSelector('[data-native-path="gatcha_screen_generic_power_points_drop/power_count/description_txt"]');
  const content = await page.locator('.native-reward').textContent(); assert.match(content, /200/);
  assert.equal(await page.evaluate(() => window.__brawl.store.value.progression.balances.PowerPoints), 200);
  const pending = await page.evaluate(() => window.__brawl.store.value.progression.pendingRewards);
  assert.deepEqual(pending, [{ index: 1, currency: 'PowerPoints', amount: 200, after: 200 }]);
  await page.screenshot({ path: `${CONFIG.output}/powerpoints.png` });
  await page.reload(); await page.waitForSelector('.native-home');
  await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-reward');
  assert.equal(await page.locator('.native-reward').getAttribute('data-reward-index'), '1');
  assert.equal(await page.evaluate(() => window.__brawl.store.value.progression.balances.PowerPoints), 200);
  await page.keyboard.press('Escape'); await page.locator('[data-milestone="2"]').click(); await page.waitForSelector('.native-reward');
  assert.equal(await page.locator('.native-reward').getAttribute('data-reward-index'), '1');
  assert.equal(await page.evaluate(() => window.__brawl.store.value.progression.balances.Coins), 0);
  report.checks.push('Actual Power Points receipt resumes after reload/Escape; pending presentation prevents a later UI grant and never duplicates the balance');
  await page.evaluate(() => { window.__rewardSave = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('fixture quota', 'QuotaExceededError'); }; });
  await page.locator('[data-action="reward-continue"]').click(); await page.waitForFunction(() => document.querySelector('[data-reward-error]')?.textContent.includes('Could not save'));
  assert.deepEqual(await page.evaluate(() => window.__brawl.store.value.progression.pendingRewards), pending);
  await page.evaluate(() => { Storage.prototype.setItem = window.__rewardSave; delete window.__rewardSave; });
  await page.locator('[data-action="reward-continue"]').click(); await page.waitForSelector('.native-reward', { state: 'detached' });
  assert.equal(await page.evaluate(() => window.__brawl.store.value.progression.pendingRewards), undefined);
  await page.locator('[data-milestone="2"]').click(); await page.waitForSelector('.native-reward');
  await page.waitForSelector('[data-native-path="gatcha_screen_gold_drop/icon_animation/txt"]');
  assert.equal(await page.locator('[data-native-path="gatcha_screen_gold_drop/icon_animation/txt"]').textContent(), 'x 200');
  await page.waitForTimeout(700); await page.screenshot({ path: `${CONFIG.output}/coins.png` });
  await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(120);
  assert.equal(await page.locator('[data-native-path="gatcha_screen_gold_drop/icon_animation/txt"]').textContent(), 'x 200');
  await page.screenshot({ path: `${CONFIG.output}/coins-landscape.png` });
  await page.keyboard.press('Enter'); await page.waitForSelector('.native-reward', { state: 'detached' });
  await page.locator('[data-milestone="3"]').click(); await page.waitForSelector('.native-reward');
  await page.waitForSelector('[data-native-path="gatcha_screen_recruit_token_drop/icon_animation/txt"]');
  assert.equal(await page.locator('[data-native-path="gatcha_screen_recruit_token_drop/icon_animation/txt"]').textContent(), 'x 160');
  await page.keyboard.press('Enter'); await page.waitForSelector('.native-reward', { state: 'detached' });
  assert.deepEqual(await page.evaluate(() => window.__brawl.store.value.progression.balances), { Coins: 200, PowerPoints: 200, Credits: 0, Bling: 0, Diamonds: 0 });
  assert.equal(await page.evaluate(() => window.__brawl.store.value.progression.localRecruitment.fame), 160);
  await page.reload(); await page.waitForSelector('.native-home'); await page.locator('[data-action="trophies"]').click(); await page.waitForSelector('.native-trophies');
  assert.equal(await page.locator('.native-reward').count(), 0);
  report.checks.push('Acknowledgement quota rollback/retry, original Coin/Credit quantities, landscape resize, Enter and final reload preserve grants exactly once');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(async () => {
    const { NativeAssets } = await import('/src/ui/shell/native-assets.ts');
    const game = await (await fetch('/assets/game-data.json')).json();
    const assets = await NativeAssets.load(game); await assets.ensureRewards(); window.__rewardFixtureAssets = assets;
    const host = document.createElement('section'); host.id = 'reward-fixture'; host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#064bad'; document.body.append(host);
  });
  report.visualFixtures = [];
  for (const [currency, amount, quantity] of [['Coins', 200, 'x 200'], ['PowerPoints', 200, '200'], ['Credits', 160, 'x 160'], ['Diamonds', 9, 'x 9'], ['Bling', 200, 'x 200']]) {
    const text = await page.evaluate(async ({ currency, amount }) => {
      const { nativeRewardFrame, nativeRewardBackdrop } = await import('/src/ui/progression/native-rewards.ts');
      const assets = window.__rewardFixtureAssets, host = document.querySelector('#reward-fixture');
      host.innerHTML = nativeRewardBackdrop(assets) + nativeRewardFrame(assets, { index: 1, currency, amount, after: amount }, 30);
      await Promise.all([...host.querySelectorAll('image')].map(node => new Promise(resolve => { const image = new Image(); image.onload = image.onerror = resolve; image.src = node.getAttribute('href'); })));
      return host.textContent;
    }, { currency, amount });
    assert.ok(text.includes(quantity), `${currency}: ${text}`);
    await page.screenshot({ path: `${CONFIG.output}/fixture-${currency}.png` }); report.visualFixtures.push({ currency, amount, readOnly: true });
  }
  await page.evaluate(() => { document.querySelector('#reward-fixture').remove(); delete window.__rewardFixtureAssets; });
  report.checks.push('Five source currency reveal branches render their quantities in read-only browser fixtures; these fixtures grant no rewards');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {}); throw error; }
finally { await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify(report)); }
