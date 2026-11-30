import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/projectiles', timeout: 60000 };
const CASES = ['shelly', 'colt', 'brock', 'spike', 'barley', 'crow', 'grom', 'willow', 'nani', 'leon', 'pam', 'penny'];
const report = { status: 'running', scenario: 'Induced local source projectile rendering, both teams, paused bots; native Android comparison unrun', checks: [], loadingChecks: [], expectedHttpFailures: [], errors: [], failures: [] };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  let inducedManifestFailure = true;
  page.on('response', response => {
    if (response.status() >= 400) {
      const record = `${response.status()} ${response.url()}`;
      if (response.status() === 500 && response.url().endsWith('/assets/projectiles/manifest.json') && inducedManifestFailure) report.expectedHttpFailures.push(record);
      else report.failures.push(record);
    }
  });
  await page.goto(CONFIG.url);
  await page.waitForSelector('.native-home');
  await page.route('**/assets/projectiles/manifest.json', route => route.fulfill({ status: 500, body: 'induced local graphics failure' }), { times: 1 });
  await page.locator('[data-action=play]').click();
  await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(), /COULD NOT LOAD/);
  assert.equal(await page.evaluate(() => window.__brawl.match), null);
  assert.equal(await page.locator('.asset-loading').count(), 0);
  inducedManifestFailure = false;
  await page.locator('dialog[open] [data-action=close]').first().click();
  report.loadingChecks.push('Manifest HTTP 500 surfaces a recoverable loading error before entering combat');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/projectiles/manifest.json', async route => { await gate; await route.continue(); }, { times: 1 });
  await page.locator('[data-action=play]').click();
  await page.waitForSelector('.asset-loading');
  await page.locator('[data-action=cancel-load]').click();
  release();
  await page.waitForFunction(() => window.__brawl.renderer.projectileGraphics.manifest !== null);
  await page.evaluate(async () => {
    const data = await (await fetch('/assets/game-data.json')).json();
    await window.__brawl.renderer.projectileGraphics.ensure({ fighters: data.roster.map(brawler => ({ brawler })) }, data);
  });
  assert.equal(await page.evaluate(() => window.__brawl.match), null);
  assert.ok(await page.locator('.native-home').isVisible());
  report.loadingChecks.push('Cancelled loading does not commit a stale match; graphics can be prepared again');
  for (const id of CASES) {
    await page.evaluate(id => { window.__brawl.store.value.selected = id; }, id);
    await page.locator('[data-action=play]').click();
    await page.waitForSelector('.match-screen');
    await page.locator('[data-action=pause]').click();
    await page.waitForSelector('dialog[open]');
    const snapshot = await page.evaluate(async () => {
      const m = window.__brawl.match, renderer = window.__brawl.renderer;
      for (const row of m.grid.cells) row.fill('.'); m.grid.revision++;
      m.bullets.length = 0; m.areas.length = 0; m.events.length = 0; m.time = 5;
      for (const f of m.fighters) Object.assign(f, { x: 2, y: 2, hp: 1e6, maxHp: 1e6, cooldown: 9999, nextThink: Infinity, path: [], shield: 0, statuses: [], burst: null, dash: null, lastCombat: m.time });
      Object.assign(m.player, { x: m.grid.width / 2 - 3, y: m.grid.height - 10, cooldown: 0, superCharge: 1 });
      const enemy = m.fighters[3];
      Object.assign(enemy, { brawler: m.player.brawler, x: m.player.x + 6, y: m.player.y, cooldown: 0 });
      await renderer.projectileGraphics.ensure(m, window.__brawl.match.data ?? await (await fetch('/assets/game-data.json')).json());
      if (!m.attack(m.player, enemy, false) || !m.attack(enemy, m.player, false)) throw new Error('Fixture attack was rejected');
      m.step(1 / 60);
      document.querySelector('dialog[open]').style.visibility = 'hidden';
      const midpoint = { x: (m.player.x + enemy.x) / 2, y: m.player.y };
      renderer.render(0.016, m, midpoint, false, false);
      const objects = renderer.world.children.filter(object => object.name.startsWith('source-projectile:'));
      const inspect = () => objects.map(object => ({
        name: object.name,
        display: renderer.projectileGraphics.instances.get(Number([...renderer.projectileGraphics.instances].find(([, instance]) => instance.root === object)?.[0]))?.display?.root.name,
        parts: [...renderer.projectileGraphics.instances.values()].find(instance => instance.root === object)?.display?.lastParts ?? [],
        children: object.children.map(child => ({
          type: child.type, visible: child.visible, scale: child.scale.toArray(),
          meshes: child.children.filter(mesh => mesh.isMesh).map(mesh => ({ visible: mesh.visible, transform: mesh.matrix.toArray(), uv: [...mesh.geometry.attributes.uv.array] })),
        })),
      }));
      const first = inspect();
      for (const bullet of m.bullets) bullet.age += 0.15;
      renderer.render(0.016, m, midpoint, false, false);
      return { id: m.player.brawler.id, bullets: m.bullets.map(b => ({ name: b.source.Name, team: b.team })), first, later: inspect(), diagnostics: renderer.projectileGraphics.diagnostics };
    });
    assert.ok(snapshot.bullets.length >= 2, `${id}: both team fixture shots missing`);
    assert.equal(snapshot.first.length, snapshot.bullets.length, `${id}: source graphics did not replace every shot`);
    assert.equal(snapshot.diagnostics.sourceInstances, snapshot.bullets.length);
    assert.deepEqual(snapshot.diagnostics.unresolved, []);
    const exports = new Set(snapshot.first.map(object => object.display));
    assert.equal(exports.size, 2, `${id}: allied/enemy source exports were not selected separately`);
    assert.ok(snapshot.diagnostics.graphParts > 0, `${id}: no native geometry submitted`);
    if (['shelly', 'brock', 'crow'].includes(id)) assert.notDeepEqual(snapshot.first.map(object => object.parts), snapshot.later.map(object => object.parts), `${id}: animation remains frozen`);
    for (const object of snapshot.first) for (const child of object.children) {
      assert.ok(child.scale.every(Number.isFinite));
      for (const mesh of child.meshes) {
        assert.ok(mesh.transform.every(Number.isFinite));
        assert.ok(mesh.uv.every(value => Number.isFinite(value) && value >= 0 && value <= 1), `${id}: invalid source atlas coordinates`);
      }
    }
    await page.screenshot({ path: `${CONFIG.output}/${id}.png` });
    await page.locator('[data-action=exit]').evaluate(element => element.click());
    await page.waitForSelector('.native-home');
    assert.equal(await page.evaluate(() => window.__brawl.renderer.projectileGraphics.diagnostics.sourceInstances), 0, `${id}: projectile instances leaked after exit`);
    report.checks.push(snapshot);
    console.log(`PASS ${id}: ${snapshot.first.length} source projectiles, both teams, released`);
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error);
  if (page) await page.screenshot({ path: `${CONFIG.output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await writeFile(`${CONFIG.output}/verification.json`, JSON.stringify(report, null, 2));
  await browser.close();
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors, failures: report.failures, error: report.error }));
}
