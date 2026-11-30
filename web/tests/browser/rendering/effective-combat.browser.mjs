import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const base = process.env.BRAWL_URL ?? 'http://127.0.0.1:5173';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/effective-combat';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceNames = ['platform/data/effective-combat-patch.ts', 'platform/data/effective-combat-patch-manifest.json',
  'platform/data/game-data.ts', 'game/core/match.ts', 'ui/collection/brawler-info.ts'];
const sources = async () => Object.fromEntries(await Promise.all(sourceNames.map(async name =>
  [name, sha(await readFile(new URL('../src/' + name, new URL("../../", import.meta.url))))])));
const report = { status: 'running', base, runnerSha256: sha(await readFile(new URL(import.meta.url))),
  sources: await sources(), errors: [], failedResponses: [],
  scope: 'Observed Android-cache balancing applied through real UI acquisition and the local combat route; no native pixel comparison.' };
const manifest = JSON.parse(await readFile(new URL('../../../src/platform/data/effective-combat-patch-manifest.json', import.meta.url)));
const browser = await chromium.launch();
await mkdir(output, { recursive: true });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) report.failedResponses.push(response.url()); });
  await page.addInitScript(() => localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
    version: 1, selected: 'amber', sound: false, music: false,
  })));
  await page.goto(base);
  await page.waitForSelector('.native-home');
  report.entry = await page.locator('script[type=module][src]:not([src="/@vite/client"])').first().getAttribute('src');
  report.entrySha256 = sha(await (await page.request.get(new URL(report.entry, base).href)).body());
  await page.locator('[data-action=brawlers]').click();
  await page.locator('#brawler-search').fill('amber');
  await page.locator('.native-brawler-card[data-value="amber"]').click();
  const detail = page.locator('.native-brawler-detail');
  await detail.waitFor();
  report.amberAttackSummary = await detail.locator('[data-native-path$="/stat_attack/attack_txt"]').textContent();
  assert.equal(report.amberAttackSummary, '1800');
  await page.screenshot({ path: output + '/amber-effective-stats.png' });
  report.runtimeData = await page.evaluate(manifest => {
    if (!window.__brawl) return { available: false };
    const game = window.__brawl.assets.game;
    let fields = 0;
    for (const [table, data] of Object.entries(manifest.tables)) {
      for (const change of data.changes) {
        if (!change.runtimeRepresented) continue;
        const row = table === 'area_effects_logic' ? game.areas.find(row => row.Name === change.name)
          : game.schemas[({ characters: 'characters', skills: 'skills', projectiles_logic: 'projectiles' })[table]][change.name];
        for (const field of change.fields) {
          if (row?.[field.name] !== field.cache) throw new Error('Runtime cache delta missing: ' + change.name + '.' + field.name);
          fields++;
        }
      }
    }
    return { available: true, verifiedFields: fields };
  }, manifest);
  await detail.locator('[data-action=select-current]').click();
  await page.waitForSelector('.native-home:not([hidden])');
  await page.locator('[data-action=play]').click();
  await page.waitForSelector('.match-screen');
  await page.locator('[data-action=pause]').click();
  await page.waitForSelector('dialog[open]');
  report.combat = await page.evaluate(() => {
    if (!window.__brawl) return { available: false, routeOpened: true };
    const match = window.__brawl.match;
    for (const row of match.grid.cells) row.fill('.');
    match.grid.revision++;
    for (const fighter of match.fighters) Object.assign(fighter, { cooldown: 999, nextThink: Infinity, shield: 0, path: [], burst: null });
    const player = match.player, target = match.fighters[3];
    Object.assign(player, { x: 10.5, y: 13.5, cooldown: 0, ammo: 3 });
    Object.assign(target, { x: 10.5, y: 10.5, hp: 100000, maxHp: 100000 });
    match.bullets.length = 0;
    if (!match.attack(player, target, false)) throw new Error('Amber fixture attack rejected');
    match.step(1 / 20);
    return { available: true, projectileDamage: match.bullets[0]?.damage,
      normalChargeMultiplier: player.brawler.character.UltiChargeMul,
      superChargeMultiplier: player.brawler.character.UltiChargeUltiMul };
  });
  if (report.combat.available) {
    assert.equal(report.combat.projectileDamage, 180);
    assert.equal(report.combat.normalChargeMultiplier, '94');
    assert.equal(report.combat.superChargeMultiplier, '40');
  }
  await page.locator('[data-action=exit]').evaluate(button => button.click());
  await page.waitForSelector('.native-home');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  assert.deepEqual(await sources(), report.sources, 'Relevant source changed during verification');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error);
  if (page && !page.isClosed()) {
    report.failureState = await page.evaluate(() => ({
      text: document.body.innerText.slice(-5000),
      dialogs: [...document.querySelectorAll('dialog')].map(node => ({open:node.open,text:node.innerText})),
      loading: [...document.querySelectorAll('[class*=loading]')].map(node=>({class:node.className,hidden:node.hidden,text:node.textContent?.slice(0,500)})),
    })).catch(error => ({ diagnosticError: String(error) }));
    await page.screenshot({ path: output + '/failure.png', timeout: 10000 }).catch(() => {});
  }
  throw error;
} finally {
  await browser.close();
  await writeFile(output + '/verification.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
