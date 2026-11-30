import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: process.env.BRAWL_OUTPUT ?? 'test-results/results', timeout: 60000 };
const CASES = [
  { name: 'team-victory', mode: 'GemGrab', team: 0, victory: true, rank: 1, title: 'VICTORY!' },
  { name: 'team-defeat', mode: 'GemGrab', team: 1, victory: false, rank: 2, title: 'DEFEAT' },
  { name: 'team-draw', mode: 'GemGrab', team: -1, victory: false, rank: 2, title: 'Draw' },
  { name: 'solo-victory', mode: 'Showdown', team: 0, victory: true, rank: 1, title: 'You are #1!' },
  { name: 'solo-defeat', mode: 'Showdown', team: 0, victory: false, rank: 8, title: 'Rank: 8' }
];
const data = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const report = { build: data.build, checks: [], errors: [], failures: [], inputMethod: 'Local Match.finish is invoked to exercise each result state; outcomes are induced fixtures', nativeAndroidComparison: 'unrun' };
const browser = await chromium.launch({ headless: true });
await mkdir(CONFIG.output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`); });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  for (const fixture of CASES) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(mode => { const value = window.__brawl.store.value; value.mode = mode; value.arena = ''; }, fixture.mode);
    const before = await page.evaluate(() => window.__brawl.store.value.played);
    await page.locator('[data-action=play]').click();
    await page.waitForSelector('.match-screen');
    const stats = await page.evaluate(fixture => {
      const match = window.__brawl.match, enemy = match.fighters.find(f => f.team !== match.player.team);
      enemy.shield = 0;
      match.damage(enemy, enemy.maxHp * 2, match.player.id);
      match.finish(fixture.team, fixture.victory, fixture.rank);
      return { kills: match.player.kills, damage: match.player.damageDealt };
    }, fixture);
    await page.waitForSelector('.native-results[data-stage=team]');
    const heading = page.locator('[data-native-path^="battle_end_top_left/result_container/result/"] text').first();
    assert.equal(await heading.textContent(), fixture.title);
    const bounds = await heading.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.y + bounds.height < 180, `${fixture.name}: native title is clipped`);
    const actors = await page.evaluate(() => window.__brawl.renderer.resultActors.map(actor => ({ uuid: actor.root.uuid, current: actor.current, position: actor.root.position.toArray() })));
    assert.equal(actors.length, fixture.mode === 'Showdown' ? 1 : 6);
    assert.ok(actors.every(actor => actor.position.every(Number.isFinite)));
    if (fixture.name === 'solo-defeat') assert.ok(actors.every(actor => actor.current === 'lose'));
    if (fixture.name === 'team-draw') assert.ok(actors.every(actor => actor.current === 'idle'));
    await page.locator('[data-action=result-stats]').click();
    assert.deepEqual(await page.evaluate(() => window.__brawl.renderer.resultActors.map(actor => actor.root.uuid)), actors.map(actor => actor.uuid), 'Statistics must not restart the result animations');
    const score = page.locator('[data-native-path="battle_end_center/info_cards_ph/member_3/score_container"]');
    assert.equal(await score.count(), 0);
    assert.equal(await page.locator('[data-native-path="battle_end_center/info_cards_ph/member_3/stat_kills/amount_txt"]').textContent(), String(stats.kills));
    assert.equal(await page.locator('[data-native-path="battle_end_center/info_cards_ph/member_3/stat_extra/amount_txt"]').textContent(), String(stats.damage));
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${CONFIG.output}/${fixture.name}.png` });
    await page.locator('[data-action=result-proceed]').click();
    await page.waitForSelector('.native-results[data-stage=player]');
    assert.equal(await page.evaluate(() => window.__brawl.renderer.resultActors.length), 1);
    assert.equal(await page.locator('[data-native-path="battle_end_center/info_cards_ph/member_3/player_name"]').count(), 0);
    await page.setViewportSize({ width: 844, height: 390 });
    const exit = page.locator('[data-action=lobby]');
    const exitBounds = await (await page.waitForFunction(() => {
      const svg = document.querySelector('.native-results>svg');
      const button = document.querySelector('.native-results [data-action=lobby]');
      if (!svg || !button || Math.abs(svg.viewBox.baseVal.width / svg.viewBox.baseVal.height - innerWidth / innerHeight) > 0.00001) return false;
      const rect = button.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : false;
    })).jsonValue();
    assert.ok(exitBounds && exitBounds.x >= 0 && exitBounds.y >= 0 && exitBounds.x + exitBounds.width <= 844 && exitBounds.y + exitBounds.height <= 390, 'Result exit must remain inside the touch viewport');
    assert.equal(await page.evaluate(() => window.__brawl.store.value.played), before + 1);
    await page.screenshot({ path: `${CONFIG.output}/${fixture.name}-player-touch.png` });
    if (fixture.name === 'team-victory') {
      await page.locator('[data-action=play]').click();
      await page.waitForSelector('.match-screen');
      assert.equal(await page.locator('#native-result-background').count(), 0);
      assert.equal(await page.evaluate(() => window.__brawl.renderer.resultActors.length), 0);
      await page.keyboard.press('Escape');
      await page.locator('[data-action=exit]').click();
    } else await exit.click();
    await page.waitForSelector('.native-home');
    assert.equal(await page.locator('#native-result-background').count(), 0);
    assert.equal(await page.evaluate(() => window.__brawl.renderer.resultActors.length), 0);
    report.checks.push({ name: fixture.name, actors, stats });
    console.log(`PASS ${fixture.name}: title, lineup, statistics, personal stage, touch resize and exit`);
  }
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failures, []);
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
