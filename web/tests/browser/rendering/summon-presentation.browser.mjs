import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG = {url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/summon-presentation', timeout: 60000};
const data = JSON.parse(await readFile('public/assets/native/fighter_labels/data.json', 'utf8'));
const report = {status: 'running', build: data.build, checks: [], summons: [], injected: [], errors: [], failures: [], nativeAndroidComparison: 'unrun'};
await mkdir(CONFIG.output, {recursive: true});
const browser = await chromium.launch({headless: true}); let page;
try {
  page = await browser.newPage({viewport: {width: 1280, height: 720}}); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('response', response => {if (response.status() >= 400) report.failures.push(`${response.status()} ${response.url()}`);});
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  for (const mutation of ['missing', 'offset']) {
    await page.route('**/fighter_labels/data.json', async route => {
      const response = await route.fetch(), changed = JSON.parse(await response.text());
      if (mutation === 'missing') delete changed.summons.bear;
      else changed.summons.turret.character.HealthBarOffsetY = '-999';
      await route.fulfill({response, json: changed});
    }, {times: 1});
    await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
    assert.match(await page.locator('dialog[open]').textContent(), /Summon health binding/);
    assert.equal(await page.evaluate(() => window.__brawl.match), null);
    report.injected.push(`${mutation} summon binding prevents match entry`);
    await page.locator('dialog[open] [data-action=close]').first().click();
  }
  report.checks.push('Missing and altered summon bindings reject the whole label acquisition; retry remains possible');

  for (const selected of ['nita', 'jessie']) {
    await page.evaluate(id => {window.__brawl.store.value.selected = id;}, selected);
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    const created = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl;
      m.step = () => {}; m.time = m.presentationTime = 5;
      m.events.length = m.bullets.length = m.areas.length = m.crates.length = 0;
      for (const row of m.grid.cells) row.fill('.'); m.grid.revision++;
      const p = m.player; Object.assign(p, {x: m.grid.width / 2, y: m.grid.height * .65, cooldown: 0, superCharge: 1, shield: 0, dash: null});
      m.attack(p, {x: p.x + 1.5, y: p.y}, true); r.render(0, m, null, false, false);
      const pet = m.pets.at(-1), label = r.petLabels.get(pet.id), element = label.element;
      const health = element.querySelector('[data-native-path$="/health_bar"]');
      const rect = health.getBoundingClientRect();
      return {kind: pet.kind, owner: pet.owner, player: p.id, id: pet.id, hp: pet.hp, maxHp: pet.maxHp,
        hidden: element.hidden, data: {...element.dataset}, text: element.textContent,
        health: {width: rect.width, height: rect.height}, css: {width: getComputedStyle(element).width, origin: getComputedStyle(element).transformOrigin},
        paths: [...element.querySelectorAll('[data-native-path]')].map(n => n.dataset.nativePath), aria: element.getAttribute('aria-label')};
    });
    assert.equal(created.owner, created.player); assert.notEqual(created.id, created.player);
    assert.equal(created.hidden, false); assert.equal(created.data.role, 'ally');
    assert.equal(created.data.sourceExport, data.badges.Medium.roles.ally.top);
    assert.equal(created.data.sourceOffsetY, data.summons[created.kind].character.HealthBarOffsetY);
    assert.equal(created.data.hpFrame, '0'); assert.equal(created.data.damageFrame, '0');
    assert.equal(created.css.width, '1px'); assert.ok(created.health.width > 10 && created.health.height > 5);
    assert.match(created.text, new RegExp(String(created.hp)));
    assert.ok(created.paths.every(path => !/\/(player_name|reload|stars|player_buffs|wanted_star)(\/|$)/.test(path)));

    const damage = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl, pet = m.pets.at(-1), label = r.petLabels.get(pet.id), e = label.element;
      pet.hp = pet.maxHp / 2; r.render(0, m, null, false, false);
      const hit = {...e.dataset}; r.render(.2, m, null, false, false); const waiting = {...e.dataset};
      r.render(.16, m, null, false, false); const advancing = {...e.dataset};
      r.render(.5, m, null, false, false); const settled = {...e.dataset};
      pet.hp = pet.maxHp; r.render(0, m, null, false, false); const healed = {...e.dataset};
      const original = pet.team; pet.team = original + 1; r.render(0, m, null, false, false);
      const enemy = {data: {...e.dataset}, text: e.textContent};
      pet.team = original; r.render(0, m, null, false, false);
      pet.hp = 1000.1; r.render(0, m, null, false, false); const fraction = {data: {...e.dataset}, text: e.textContent};
      return {hit, waiting, advancing, settled, healed, enemy, fraction};
    });
    assert.equal(damage.hit.hpFrame, '50'); assert.equal(damage.hit.damageFrame, '0');
    assert.equal(damage.waiting.damageFrame, '0'); assert.ok(Number(damage.advancing.damageFrame) > 0 && Number(damage.advancing.damageFrame) < 50);
    assert.equal(damage.settled.damageFrame, '50'); assert.equal(damage.healed.damageFrame, '0');
    assert.equal(damage.enemy.data.role, 'enemy'); assert.equal(damage.enemy.data.sourceExport, data.badges.Medium.roles.enemy.top);
    assert.match(damage.fraction.text, /1001/);

    const guards = await page.evaluate(() => {
      const {match: m, renderer: r, library: lib} = window.__brawl, pet = m.pets.at(-1), label = r.petLabels.get(pet.id), e = label.element;
      const state = () => ({hidden: e.hidden, empty: e.childElementCount === 0, failure: e.dataset.failure ?? null, body: r.petActors.get(pet.id)?.root.visible, shadow: r.combatShadowGraphics.diagnostics.instances.find(i => i.id === pet.id)?.visible});
      const cases = [];
      for (const [key, value] of [['hp', NaN], ['maxHp', 0], ['hp', pet.maxHp + 1], ['x', NaN]]) {
        const previous = pet[key]; pet[key] = value; r.render(0, m, null, false, false); cases.push({key, ...state()});
        pet[key] = previous; r.render(0, m, null, false, false); cases.at(-1).recovered = !e.hidden && !e.dataset.failure;
      }
      const source = lib.combatPetSource(pet.kind).character, offset = source.HealthBarOffsetY;
      source.HealthBarOffsetY = '-999'; r.render(0, m, null, false, false); const drift = state();
      source.HealthBarOffsetY = offset; r.render(0, m, null, false, false); const recovered = state();
      label.update(pet, source, 'ally', false, 0, 0, 0, 1); const hiddenInput = state();
      r.render(0, m, null, false, false); const shownAgain = {...e.dataset};
      const playerX = m.player.x; m.player.x = NaN; r.render(0, m, null, false, false); const camera = {hidden: e.hidden, parentHidden: r.labelLayer.hidden};
      m.player.x = playerX; r.render(0, m, null, false, false); const cameraRecovered = !e.hidden;
      return {cases, drift, recovered, hiddenInput, shownAgain, camera, cameraRecovered};
    });
    for (const row of guards.cases) {assert.equal(row.hidden, true, row.key); assert.equal(row.empty, true, row.key); assert.equal(row.body, false); assert.equal(row.shadow, false); assert.equal(row.recovered, true);}
    assert.equal(guards.drift.hidden, true); assert.match(guards.drift.failure, /binding/); assert.equal(guards.drift.body, false); assert.equal(guards.drift.shadow, false);
    assert.equal(guards.recovered.hidden, false); assert.equal(guards.recovered.failure, null);
    assert.equal(guards.hiddenInput.hidden, true); assert.equal(guards.hiddenInput.empty, true);
    assert.equal(guards.shownAgain.damageFrame, guards.shownAgain.hpFrame);
    assert.equal(guards.camera.hidden, true); assert.equal(guards.camera.parentHidden, true); assert.equal(guards.cameraRecovered, true);

    const cleanup = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl, pet = m.pets.at(-1), old = r.petLabels.get(pet.id);
      const owner = m.player; owner.cooldown = 0; owner.superCharge = 1;
      m.attack(owner, {x: owner.x + 1.5, y: owner.y}, true); r.render(0, m, null, false, false);
      const next = m.pets.at(-1), nextLabel = r.petLabels.get(next.id);
      const recast = {oldDetached: !old.element.isConnected, oldCleared: old.element.childElementCount === 0, oldGone: !r.petLabels.has(pet.id), count: r.petLabels.size, different: next.id !== pet.id};
      next.hp = 0; r.render(0, m, null, false, false);
      const dead = {count: r.petLabels.size, detached: !nextLabel.element.isConnected, cleared: nextLabel.element.childElementCount === 0};
      owner.cooldown = 0; owner.superCharge = 1; m.attack(owner, {x: owner.x + 1.5, y: owner.y}, true); r.render(0, m, null, false, false);
      return {recast, dead};
    });
    assert.deepEqual(cleanup.recast, {oldDetached: true, oldCleared: true, oldGone: true, count: 1, different: true});
    assert.deepEqual(cleanup.dead, {count: 0, detached: true, cleared: true});
    await page.screenshot({path: `${CONFIG.output}/${selected}-health.png`});
    report.summons.push({selected, created, damage, guards, cleanup});
    await page.keyboard.press('Escape');
    const paused = await page.locator('.native-summon-label').getAttribute('data-damage-frame'); await page.waitForTimeout(150);
    assert.equal(await page.locator('.native-summon-label').getAttribute('data-damage-frame'), paused);
    await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
    assert.equal(await page.locator('.native-summon-label').count(), 0);
    assert.equal(await page.evaluate(() => window.__brawl.renderer.petLabels.size), 0);
  }
  report.checks.push('Actual Nita and Jessie Supers render source ally health-only badges, correct distinct offsets and real text geometry');
  report.checks.push('Both badges apply native integer health frames, delayed damage, immediate healing and explicit fractional-HP conversion; enemy role switches exports');
  report.checks.push('Invalid HP/position, changed source binding, hidden presentation and invalid camera clear the badge; body/shadow hide on failed snapshots and recover');
  report.checks.push('Recast, death, pause and exit clear or freeze the actual view without detached SVG retention');

  for (const size of [{width: 844, height: 390}, {width: 390, height: 844}]) {
    await page.setViewportSize(size); await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    const resized = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl; m.step = () => {}; m.time = 5;
      Object.assign(m.player, {cooldown: 0, superCharge: 1});
      m.attack(m.player, {x: m.player.x + 1, y: m.player.y}, true); r.render(0, m, null, false, false);
      const e = [...r.petLabels.values()][0].element, health = e.querySelector('[data-native-path$="/health_bar"]'), rect = health.getBoundingClientRect();
      return {hidden: e.hidden, text: e.textContent, width: rect.width, height: rect.height, transform: e.style.transform};
    });
    assert.equal(resized.hidden, false); assert.ok(resized.width > 5 && resized.height > 2);
    await page.screenshot({path: `${CONFIG.output}/viewport-${size.width}x${size.height}.png`});
    report.checks.push({name: 'Source summon health at alternate viewport', size, resized});
    await page.keyboard.press('Escape'); await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = error.stack;
  if (page) await page.screenshot({path: `${CONFIG.output}/failure.png`}).catch(() => {});
  throw error;
} finally {
  await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close();
  console.log(JSON.stringify({status: report.status, checks: report.checks.length, summons: report.summons.length, injected: report.injected.length, errors: report.errors, failures: report.failures}));
}
