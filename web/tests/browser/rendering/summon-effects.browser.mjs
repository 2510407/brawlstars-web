import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const CONFIG = {url: process.env.BRAWL_URL ?? 'http://127.0.0.1:5173', output: 'test-results/summon-effects', timeout: 60000};
const manifest = JSON.parse(await readFile('public/assets/effects/manifest.json', 'utf8'));
const audio = JSON.parse(await readFile('public/assets/audio/native/manifest.json', 'utf8'));
const graphPath = manifest.graphs['sc/effects_brawler.sc'].path;
const report = {status: 'running', build: manifest.build, checks: [], summons: [], injected: [], errors: [], failures: [], nativeAndroidComparison: 'unrun'};
await mkdir(CONFIG.output, {recursive: true}); const browser = await chromium.launch({headless: true}); let page;
try {
  page = await browser.newPage({viewport: {width: 1280, height: 720}}); page.setDefaultTimeout(CONFIG.timeout);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => {if (r.status() >= 400 && !(r.status() === 503 && r.url().endsWith(graphPath))) report.failures.push(`${r.status()} ${r.url()}`);});
  await page.addInitScript(() => {
    window.__played = []; const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {window.__played.push(this.src); return play.call(this);};
  });
  await page.goto(CONFIG.url); await page.waitForSelector('.native-home');
  await page.route('**/assets/effects/manifest.json', async route => {
    const response = await route.fetch(), changed = await response.json(); changed.summons.turret.AutoAttackStartEffect = 'bear_attack';
    await route.fulfill({response, json: changed});
  }, {times: 1});
  await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(), /Summon effect binding changed/);
  assert.equal(await page.evaluate(() => window.__brawl.match), null); report.injected.push('Changed summon FX source prevents match commit');
  await page.locator('dialog[open] [data-action=close]').first().click();
  await page.route('**' + graphPath, route => route.fulfill({status: 503, body: 'Injected summon FX graph failure'}), {times: 1});
  await page.locator('[data-action=play]').click(); await page.waitForSelector('dialog[open]');
  assert.match(await page.locator('dialog[open]').textContent(), /HTTP 503/); assert.equal(await page.evaluate(() => window.__brawl.match), null);
  report.injected.push('Required source graph failure prevents match commit');
  await page.locator('dialog[open] [data-action=close]').first().click();
  report.checks.push('Source drift and required graph failure reject acquisition; fresh retry enters a complete match');

  for (const selected of ['nita', 'jessie']) {
    await page.evaluate(id => {window.__brawl.store.value.selected = id;}, selected);
    await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
    const spawn = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl; m.step = () => {}; m.time = m.presentationTime = 5;
      m.events.length = m.bullets.length = m.areas.length = m.pickups.length = m.crates.length = 0;
      for (const row of m.grid.cells) row.fill('.'); m.grid.revision++;
      m.fighters.forEach(f => Object.assign(f, {x: 2 + f.id, y: 2, hp: f.maxHp, shield: 0, dash: null}));
      const p = m.player; Object.assign(p, {x: m.grid.width / 2, y: m.grid.height * .65, cooldown: 0, superCharge: 1});
      m.attack(p, {x: p.x + 1.5, y: p.y}, true); r.render(0, m, null, false, false);
      m.presentationTime += .15; r.render(0, m, null, false, false);
      const pet = m.pets.at(-1), source = m.data.pets.find(p => p.id === pet.kind).character;
      const instance = [...r.effectGraphics.instances.values()].find(i => i.name === source.SpawnEffect);
      return {kind: pet.kind, name: instance.name, sourceLoop: instance.source.loop, effectiveLoop: instance.loop, position: instance.position.toArray(),
        pet: {x: pet.x, y: pet.y}, parts: r.effectGraphics.diagnostics.graphParts, sounds: window.__played.slice(), event: m.events.find(e => e.visual?.trigger === 'SpawnEffect')};
    });
    assert.equal(spawn.name, manifest.summons[spawn.kind].SpawnEffect); assert.equal(spawn.effectiveLoop, false);
    assert.deepEqual(spawn.position, [spawn.pet.x, 0, spawn.pet.y]); assert.ok(spawn.parts > 0);
    const spawnSound = manifest.effects[spawn.name].components.find(c => c.type === 'Sound').sound;
    assert.ok(spawn.sounds.some(url => url.endsWith(audio.sounds[spawnSound].path)));
    await page.screenshot({path: `${CONFIG.output}/${selected}-spawn.png`});

    const attack = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl, pet = m.pets.at(-1), target = m.fighters.find(f => f.team !== pet.team);
      for (const f of m.fighters) if (f.team !== pet.team && f !== target) f.hp = 0;
      Object.assign(target, {x: pet.x + 1, y: pet.y, hp: 10000, maxHp: 10000, shield: 0}); pet.cooldown = 0;
      const before = target.hp, soundStart = window.__played.length;
      m.stepPets(.05); r.render(0, m, null, false, false);
      const directHp = target.hp, bullet = m.bullets[0], event = m.events.findLast(e => e.visual?.trigger === 'AutoAttackStartEffect');
      if (pet.kind === 'turret') m.stepBullets(.02);
      m.presentationTime += .02; r.render(0, m, null, false, false);
      const attackName = m.data.pets.find(p => p.id === pet.kind).character.AutoAttackStartEffect;
      const nestedNames = r.effectGraphics.manifest.effects[attackName].components.filter(c => c.type === 'Effect').map(c => c.effect.split(' | ')[0]);
      const instance = [...r.effectGraphics.instances.values()].find(i => i.name === attackName || nestedNames.includes(i.name));
      const visual = {position: instance.position.toArray(), loop: instance.loop, parts: r.effectGraphics.diagnostics.graphParts, sourceZ: instance.source.effectZ};
      const calls = window.__played.slice(soundStart); r.render(0, m, null, false, false); const repeated = window.__played.slice(soundStart);
      const graphic = bullet && r.projectileGraphics.instances.get(bullet.id);
      return {before, directHp, hitHp: target.hp, sequence: pet.attackSequence, event, pet: {x: pet.x, y: pet.y},
        bullet: bullet ? {source: bullet.source.Name, height: bullet.originHeight, speed: Math.hypot(bullet.vx, bullet.vy), owner: bullet.owner} : null, visual, calls, repeated,
        projectileGraphic: graphic ? {source: graphic.graphic.source.LogicProjectile, blue: graphic.graphic.blue, parts: graphic.display?.lastParts.length, position: graphic.root.position.toArray()} : null,
        genericShots: m.events.filter(e => e.type === 'shot').length};
    });
    assert.equal(attack.sequence, 1); assert.equal(attack.visual.loop, false); assert.equal(attack.genericShots, 0);
    assert.deepEqual(attack.calls, attack.repeated);
    const attackName = manifest.summons[spawn.kind].AutoAttackStartEffect, sound = manifest.effects[attackName].components.find(c => c.type === 'Sound').sound;
    assert.ok(attack.calls.some(url => url.endsWith(audio.sounds[sound].path)));
    if (spawn.kind === 'turret') {
      assert.equal(attack.directHp, attack.before); assert.equal(attack.hitHp, attack.before);
      assert.equal(attack.bullet.source, 'MechanicTurretProjectile'); assert.equal(attack.bullet.height, 220 / 300);
      assert.equal(attack.projectileGraphic.source, 'MechanicTurretProjectile'); assert.equal(attack.projectileGraphic.blue, 'Bullet_blue'); assert.ok(attack.projectileGraphic.parts > 0);
      assert.equal(attack.projectileGraphic.position[1], 220 / 300);
    } else {assert.equal(attack.directHp, attack.before - 400); assert.equal(attack.bullet, null);}
    const expectedOffset = spawn.kind === 'bear' ? 250 : 291;
    assert.ok(Math.abs(attack.event.x - attack.pet.x - expectedOffset / 300) < 1e-9);
    await page.screenshot({path: `${CONFIG.output}/${selected}-attack.png`});
    if (spawn.kind === 'turret') {
      attack.hitHp = await page.evaluate(() => {const {match: m, renderer: r} = window.__brawl; m.stepBullets(.05); m.stepBullets(.05); r.render(0, m, null, false, false); return m.fighters.find(f => f.team !== m.player.team && f.hp > 0).hp;});
      assert.equal(attack.hitHp, attack.before - 300);
    }

    const damage = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl, pet = m.pets.at(-1);
      const before = window.__played.length; m.damagePet(pet, 1); r.render(0, m, null, false, false);
      const hit = m.events.filter(e => e.visual?.kind === 'summon' && e.visual.trigger === 'TakeDamageEffect');
      m.damagePet(pet, pet.hp); r.render(0, m, null, false, false); m.damagePet(pet, 1); r.render(0, m, null, false, false);
      const dead = m.events.filter(e => e.visual?.kind === 'summon' && e.visual.trigger === 'DeathEffect');
      const removed = {actor: r.petActors.has(pet.id), label: r.petLabels.has(pet.id), shadow: r.combatShadowGraphics.instances.has(pet.id)};
      m.presentationTime += .1; r.render(0, m, null, false, false);
      const roots = [...r.effectGraphics.instances.values()].map(i => ({name: i.name, loop: i.loop}));
      return {hitCount: hit.length, deathCount: dead.length, removed, sounds: window.__played.slice(before), roots};
    });
    assert.equal(damage.hitCount, spawn.kind === 'turret' ? 1 : 0); assert.equal(damage.deathCount, 1);
    assert.deepEqual(damage.removed, {actor: false, label: false, shadow: false}); assert.ok(damage.roots.every(r => r.loop === false));
    if (spawn.kind === 'turret') for (const sound of ['Robot_Minion_Hit_1', 'Robot_Minion_Death_1']) assert.ok(damage.sounds.some(url => url.endsWith(audio.sounds[sound].path)));
    const drained = await page.evaluate(() => {
      const {match: m, renderer: r} = window.__brawl; m.presentationTime += 8; r.render(0, m, null, false, false);
      return r.effectGraphics.diagnostics;
    });
    assert.equal(drained.instances, 0); assert.equal(drained.particles, 0);
    const relevantErrors = drained.unresolved.filter(value => /not prepared|unavailable|source missing|capacity|invalid-event/.test(value)); assert.deepEqual(relevantErrors, []);
    report.summons.push({selected, spawn, attack, damage, drained});
    await page.keyboard.press('Escape'); const played = await page.evaluate(() => window.__played.length); await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => window.__played.length), played);
    await page.locator('[data-action=exit]').click(); await page.waitForSelector('.native-home');
    assert.equal(await page.evaluate(() => window.__brawl.renderer.effectGraphics.diagnostics.instances), 0);
  }
  report.checks.push('Actual local Supers dispatch original team spawn FX and source audio through AudioSystem');
  report.checks.push('Attack FX retain native signed-integer offsets and source effectZ; repeated renders do not replay audio');
  report.checks.push('Turret shots use the source projectile and delay damage until contact; bear retains local melee contact');
  report.checks.push('Damage/death FX follow actual HP changes once; actor/health/shadow release and all one-shot FX drain naturally before the safety timeout');
  report.checks.push('Pause and exit stop pending presentation/audio work');

  const decoded = await page.evaluate(async paths => {
    const context = new AudioContext(), rows = [];
    for (const path of paths) {const response = await fetch(path), buffer = await context.decodeAudioData(await response.arrayBuffer()); rows.push({path, channels: buffer.numberOfChannels, seconds: buffer.duration, sampleRate: buffer.sampleRate});}
    await context.close(); return rows;
  }, ['Nita_ulti_bear', 'Jessie_Turret_Fire'].map(n => audio.sounds[n].path));
  assert.ok(decoded.every(row => row.channels > 0 && row.seconds > 0 && row.sampleRate > 0));
  report.checks.push({name: 'Original sound files fetched and decoded by the browser; playback calls observed, speaker/Android comparison unrun', decoded});

  await page.locator('[data-action=play]').click(); await page.waitForSelector('.match-screen');
  const enemy = await page.evaluate(() => {
    const {match: m, renderer: r} = window.__brawl; m.step = () => {}; m.time = m.presentationTime = 5; m.events.length = 0;
    const p = m.player; p.cooldown = 0; p.superCharge = 1; m.attack(p, p, true);
    const pet = m.pets.at(-1), e = m.events.find(e => e.visual?.kind === 'summon'); pet.team = p.team + 1; e.team = pet.team;
    r.render(0, m, null, false, false); return [...r.effectGraphics.instances.values()].map(i => i.name);
  });
  assert.ok(enemy.includes('spawnturret_enemy')); report.checks.push({name: 'Enemy spawn selects the original red effect definition', enemy});
  assert.deepEqual(report.errors, []); assert.deepEqual(report.failures, []); report.status = 'passed';
} catch (error) {report.status = 'failed'; report.error = error.stack; if (page) await page.screenshot({path: `${CONFIG.output}/failure.png`}).catch(() => {}); throw error;}
finally {await writeFile(`${CONFIG.output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(JSON.stringify({status: report.status, checks: report.checks.length, summons: report.summons.length, injected: report.injected.length, errors: report.errors, failures: report.failures}));}
