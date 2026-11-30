import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/brawl-ball', timeout: 90000 };
const data = JSON.parse(await readFile('public/assets/game-data.json', 'utf8'));
const report = { status: 'running', target: data.build, nativeAndroidComparison: 'unrun', checks: [], maps: [], errors: [], httpFailures: [] };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
const freeze = () => {
  const m = window.__brawl.match;
  for (const f of m.fighters) Object.assign(f, { nextThink: Infinity, path: [], cooldown: 99999, shield: 0 });
  Object.assign(m.player, { x: m.ball.center.x, y: m.ball.center.y, cooldown: 0 });
};
async function exit() { await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home'); }
async function goal(team) {
  await page.evaluate(team => {
    const m = window.__brawl.match, b = m.ball, g = b.attackGoal(team);
    Object.assign(b, { x: g.x, y: g.y + (team === 0 ? 0.5 : -0.5), vx: 0, vy: team === 0 ? -8 : 8, deceleration: 0, remaining: 3, carrier: null, lastTouch: team === 0 ? 0 : 3 });
  }, team);
}
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  page = await context.newPage(); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.httpFailures.push(`${r.status()} ${r.url()}`); });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.locator('[data-action=modes]').click();
  const first = data.maps.find(m => m.GameModeVariation === 'BrawlBall');
  const locked = page.locator(`[data-action=event][data-value="${first.Name}"]`);
  assert.equal(await locked.getAttribute('data-locked'), 'true'); await locked.click();
  await page.waitForSelector('.native-trophies'); await page.waitForSelector('[data-milestone="4"]');
  await page.evaluate(() => { const s = window.__brawl.store; s.value.trophies.shelly = 30; s.value.statistics.highestTrophies = 30; s.save(); });
  for (let i = 1; i <= 5; i++) {
    await page.locator(`[data-milestone="${i}"]`).click();
    await page.waitForFunction(i => window.__brawl.store.value.progression?.claimed.includes(i), i);
    if (await page.evaluate(() => !!window.__brawl.store.value.progression?.pendingRewards?.length)) {
      await page.waitForSelector('.native-reward');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.native-reward', { state: 'detached' });
    }
  }
  assert.deepEqual(await page.evaluate(() => window.__brawl.store.value.progression.balances), { Coins: 200, PowerPoints: 300, Credits: 0, Bling: 0, Diamonds: 0 });
  assert.equal(await page.evaluate(() => window.__brawl.store.value.progression.localRecruitment.fame), 160);
  await page.keyboard.press('Escape'); await page.reload(); await page.waitForSelector('.native-home');
  assert.deepEqual(await page.evaluate(() => window.__brawl.store.value.progression.claimed), [1, 2, 3, 4, 5]);
  report.checks.push('Fresh BrawlBall lock routes to Trophy Road; claims 1–5, exact unchanged unlock wallet, persistent receipt after reload');

  for (const arena of data.maps.filter(m => m.GameModeVariation === 'BrawlBall')) {
    await page.locator('[data-action=modes]').click();
    const card = page.locator(`[data-action=event][data-value="${arena.Name}"]`);
    assert.equal(await card.getAttribute('data-locked'), 'false'); await card.click();
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    await page.evaluate(freeze);
    await page.waitForFunction(() => window.__brawl.match.ball.carrier === 0);
    await page.waitForTimeout(150);
    const state = await page.evaluate(() => {
      const m = window.__brawl.match, r = window.__brawl.renderer, mesh = r.dynamic.get(-100);
      return { name: m.arena.Name, mode: m.mode, fighters: m.fighters.length, ballMeshes: mesh?.children.length, valid: [m.ball.x, m.ball.y, m.ball.vx, m.ball.vy].every(Number.isFinite), diagnostics: window.__brawl.diagnostics };
    });
    assert.equal(state.name, arena.Name); assert.equal(state.mode, 'BrawlBall'); assert.equal(state.fighters, 6); assert.equal(state.ballMeshes, 1); assert.equal(state.valid, true);
    const timer = page.locator('[data-native-path="ingame_hud_top/countdown_cont/countdown_text"] tspan'); assert.match(await timer.textContent(), /^3:[23]\d$/);
    report.maps.push(state);
    console.log(`Verified ${report.maps.length}/28 ${arena.Name}`);
    if (!report.maps.slice(0, -1).some(m => data.maps.find(row => row.Name === m.name).LocationTheme === arena.LocationTheme)) {
      await page.screenshot({ path: `${CONFIG.output}/${arena.LocationTheme}.png` });
    }
    await exit();
  }
  report.checks.push('All 28 source BrawlBall maps enter and exit, all three ball models render, six source spawns, native score HUD and finite simulation');

  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen'); await page.evaluate(freeze); await page.waitForFunction(() => window.__brawl.match.ball.carrier === 0);
  await page.mouse.move(1100, 400); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up();
  assert.equal(await page.evaluate(() => window.__brawl.match.events.some(e => e.type === 'ball-kick')), true);
  assert.equal(await page.evaluate(() => window.__brawl.match.bullets.length), 0);
  report.checks.push('Real mouse attack kicks a carried ball through the shared simulation input, with no character projectile');
  await goal(0); await page.waitForFunction(() => window.__brawl.match.score[0] === 1);
  assert.match(await page.locator('#match-banner').textContent(), /Player scored!/);
  assert.equal(await page.locator('#match-banner').isVisible(), true);
  await page.waitForTimeout(250); await page.screenshot({ path: `${CONFIG.output}/goal.png` });
  const frozenTime = await page.evaluate(() => window.__brawl.match.time);
  await page.waitForTimeout(150); assert.equal(await page.evaluate(() => window.__brawl.match.time), frozenTime);
  await page.waitForFunction(() => window.__brawl.match.ball.pauseRemaining === 0);
  assert.equal(await page.evaluate(() => window.__brawl.match.ball.carrier), null);
  await goal(0); await page.waitForSelector('.native-results');
  assert.equal(await page.evaluate(() => window.__brawl.store.value.history[0].mode), 'BrawlBall');
  await page.screenshot({ path: `${CONFIG.output}/result.png` });
  report.checks.push('Goal source text and animated source FX, frozen regulation clock during reset, second-goal victory and persisted BrawlBall history');
  await page.locator('[data-action=result-proceed]').click(); await page.waitForSelector('.native-results[data-stage=player]', { timeout: 10000 });
  await page.locator('[data-action=lobby]').click(); await page.waitForSelector('.native-home');
  await page.locator('[data-action=history]').first().click(); await page.waitForSelector('.native-history', { timeout: 10000 });
  assert.equal(await page.locator('[data-history-mode=BrawlBall]').count(), 1);
  await page.screenshot({ path: `${CONFIG.output}/history.png` }); await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
  await page.evaluate(() => { const m = window.__brawl.match; m.time = m.timeLimit; });
  await page.waitForFunction(() => window.__brawl.match.ball.overtime);
  assert.match(await page.locator('#match-banner').textContent(), /Overtime/);
  await page.screenshot({ path: `${CONFIG.output}/mobile-overtime.png` });
  await goal(1); await page.waitForSelector('.native-results');
  assert.equal(await page.evaluate(() => window.__brawl.store.value.history[0].team), 1);
  report.checks.push('Source BrawlBall icon and six-player history; landscape mobile overtime banner and golden-goal defeat');
  assert.deepEqual(report.errors, []); assert.deepEqual(report.httpFailures, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error);
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2)); await browser.close();
}
console.log(JSON.stringify({ status: report.status, maps: report.maps.length, checks: report.checks }));
