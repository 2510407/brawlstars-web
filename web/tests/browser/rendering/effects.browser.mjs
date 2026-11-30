import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const CONFIG = { url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/effects', timeout: 90000 };
const CASES = [{ id: 'barley', ultimate: false }, { id: 'brock', ultimate: false }, { id: 'spike', ultimate: true }, { id: 'grom', ultimate: false }, { id: 'crow', ultimate: false }, { id: 'jacky', ultimate: false }];
const report = { status: 'running', scenario: 'Induced local browser combat, paused bots, source FX playback; native Android comparison unrun', checks: [], loadingChecks: [], expectedFailures: [], errors: [], failures: [] };
await mkdir(CONFIG.output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let page;
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /WebGL|shader|THREE/.test(message.text())) report.errors.push(message.text()); });
  let induce = true;
  page.on('response', response => {
    if (response.status() < 400) return;
    const text = `${response.status()} ${response.url()}`;
    if (induce && response.status() === 500 && response.url().endsWith('/assets/effects/manifest.json')) report.expectedFailures.push(text);
    else report.failures.push(text);
  });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.route('**/assets/effects/manifest.json', route => route.fulfill({ status: 500, body: 'Induced FX manifest failure' }), { times: 1 });
  await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(), /COULD NOT LOAD/);
  assert.equal(await page.evaluate(() => window.__brawl.match), null);
  report.loadingChecks.push('FX manifest HTTP 500 prevents match entry and surfaces a recoverable error');
  induce = false; await page.locator('dialog[open] [data-action=close]').first().click();
  let release; const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/effects/manifest.json', async route => { await gate; await route.continue(); }, { times: 1 });
  await page.locator('[data-action=play]').click(); await page.waitForSelector('.asset-loading');
  await page.locator('[data-action=cancel-load]').click(); release();
  await page.waitForFunction(() => window.__brawl.renderer.effectGraphics.manifest !== null);
  assert.equal(await page.evaluate(() => window.__brawl.match), null);
  report.loadingChecks.push('Cancellation prevents stale match entry; the same resources can be prepared again');
  for (const fixture of CASES) {
    await page.evaluate(id => { window.__brawl.store.value.selected = id; }, fixture.id);
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    await page.locator('[data-action=pause]').click(); await page.waitForSelector('dialog[open]');
    const snapshot = await page.evaluate(async fixture => {
      const m = window.__brawl.match, r = window.__brawl.renderer, fx = r.effectGraphics;
      const sounds = []; fx.setSoundHandler(name => sounds.push(name));
      fx.clear(); fx.unresolved.clear();
      for (const row of m.grid.cells) row.fill('.'); m.grid.revision++;
      m.bullets.length = m.areas.length = m.events.length = m.pickups.length = 0; m.time = 5;
      for (const f of m.fighters) Object.assign(f, { x: 2, y: 2, hp: 1e6, maxHp: 1e6, cooldown: 9999, nextThink: Infinity, path: [], shield: 0, statuses: [], burst: null, dash: null, lastCombat: m.time });
      Object.assign(m.player, { x: 9, y: 18, cooldown: 0, superCharge: 1 });
      const enemy = m.fighters[3]; Object.assign(enemy, { brawler: m.player.brawler, x: 16, y: 18, cooldown: 0, superCharge: 1 });
      await Promise.all([fx.ensure(m, m.data), r.projectileGraphics.ensure(m, m.data)]);
      const rows = [m.player.brawler.weapon, m.player.brawler.super];
      if (!m.attack(m.player, { x: 9, y: 14 }, fixture.ultimate) || !m.attack(enemy, { x: 16, y: 14 }, fixture.ultimate)) throw new Error('FX fixture attack rejected');
      document.querySelector('dialog[open]').style.visibility = 'hidden';
      let triggered = false, trailParticles = 0;
      for (let tick = 0; tick < 240; tick++) {
        m.step(1 / 60);
        if (tick % 3 === 0) r.render(1 / 60, m, null, false, false);
        trailParticles = Math.max(trailParticles, fx.diagnostics.particles);
        if (m.events.some(e => e.visual?.kind === 'area' && e.visual.trigger === 'Effect') || !m.bullets.length && m.events.some(e => e.visual)) { triggered = true; break; }
      }
      for (let i = 0; i < 8; i++) { m.step(1 / 60); r.render(1 / 60, m, null, false, false); }
      const inspect = () => [...fx.instances.values()].map(i => ({ name: i.name, born: i.born, position: i.position.toArray(), clips: i.clips.map(c => ({ name: c.display.root.name, parts: c.display.lastParts.length, scale: c.display.root.scale.toArray(), ground: c.component.groundBasis })), particles: i.emitters.flatMap(e => [...e.displays.values()].map(d => ({ name: d.root.name, position: d.root.position.toArray(), parts: d.lastParts.length }))) }));
      const first = inspect(), diagnostics = fx.diagnostics;
      r.render(0, m, null, false, false); const paused = inspect();
      const areaGenericMeshes = m.areas.filter(a => r.dynamic.has(a.id)).length;
      return { fixture, triggered, first, paused, diagnostics, trailParticles, areaGenericMeshes, sounds, skill: rows[fixture.ultimate ? 1 : 0].Name };
    }, fixture);
    assert.ok(snapshot.triggered, `${fixture.id}: no terminal/area event`);
    assert.ok(snapshot.diagnostics.graphParts > 0, `${fixture.id}: no source FX geometry`);
    assert.equal(snapshot.areaGenericMeshes, 0, `${fixture.id}: generic area mesh still active`);
    assert.deepEqual(snapshot.first, snapshot.paused, `${fixture.id}: paused FX moved`);
    for (const instance of snapshot.first) {
      assert.ok(instance.position.every(Number.isFinite));
      for (const p of instance.particles) assert.ok(p.position.every(Number.isFinite));
      for (const clip of instance.clips) assert.ok(clip.scale.every(Number.isFinite));
    }
    if (fixture.id === 'barley') {
      assert.ok(snapshot.first.some(i => i.name === 'barley_def_atk'));
      assert.ok(snapshot.first.some(i => i.name === 'barley_def_atk_red'));
      assert.ok(snapshot.first.some(i => i.clips.some(c => c.ground)));
      assert.ok(snapshot.sounds.includes('Barkeep_bottle_hit'));
    }
    if (fixture.id === 'brock') assert.ok(snapshot.trailParticles > 0, 'Brock trail emitted no source particles');
    await page.screenshot({ path: `${CONFIG.output}/${fixture.id}.png` });
    const drained = await page.evaluate(() => {
      const m = window.__brawl.match, r = window.__brawl.renderer;
      m.bullets.length = m.areas.length = m.events.length = m.pickups.length = 0;
      for (const f of m.fighters) f.burst = f.dash = null;
      r.render(0, m, null, false, false);
      for (let i = 0; i < 600; i++) { m.time += 1 / 60; m.presentationTime += 1 / 60; if (i % 6 === 0) r.render(0, m, null, false, false); }
      return r.effectGraphics.diagnostics;
    });
    assert.equal(drained.instances, 0, `${fixture.id}: FX did not finish after anchors disappeared`);
    await page.locator('[data-action=exit]').evaluate(element => element.click()); await page.waitForSelector('.native-home');
    assert.equal(await page.evaluate(() => window.__brawl.renderer.effectGraphics.diagnostics.instances), 0);
    report.checks.push({ ...snapshot, drained });
    console.log(`PASS ${fixture.id}: ${snapshot.diagnostics.graphParts} source parts, ${snapshot.diagnostics.particles} particles, released`);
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
