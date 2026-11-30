import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import { RULES } from '../../../src/game/core/config';
import { areaDurationSeconds, areaRadii, projectileAreaDamage, projectileDamageMultiplier, projectileFlightSeconds } from '../../../src/game/combat/combat-source';
import { segmentCircleContact } from '../../../src/game/core/math';
import type { Arena, GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: Arena = { Name: 'combat-source-test', TID: '', Map: '', displayName: 'Combat test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 31 }, () => '.'.repeat(31)) };
function fixture(id: string) {
  const match = new Match(DATA, ARENA, id, 'Normal', 72);
  for (const fighter of match.fighters) Object.assign(fighter, { x: 2, y: 2, shield: 0, cooldown: 9999, nextThink: Infinity, path: [], hp: 100000, maxHp: 100000 });
  Object.assign(match.player, { x: 10, y: 20, cooldown: 0, superCharge: 1 });
  return match;
}
function step(match: Match, seconds: number) { for (let n = 0; n < Math.round(seconds / RULES.tick); n++) match.step(RULES.tick); }

test('default native flight branch uses rounded 50 ms ticks, including constant-time trajectories', () => {
  const grom = DATA.roster.find(b => b.id === 'grom')!.projectile;
  assert.equal(projectileFlightSeconds(grom, 2), 1.05);
  assert.equal(projectileFlightSeconds(grom, 8), 1.05);
  const barley = DATA.roster.find(b => b.id === 'barley')!.projectile;
  assert.equal(projectileFlightSeconds(barley, 3.5), 0.6);
  assert.equal(projectileFlightSeconds(barley, 7), 1.2);
});

test('source damage scaling respects explicit override modes rather than a nonempty area Damage column', () => {
  const spike = DATA.areas.find(area => area.Name === 'CactusUltiExplosion')!;
  assert.equal(projectileAreaDamage(spike, 400, 1), 400);
  const frog = DATA.areas.find(area => area.Name === 'FrogWizardWeaponArea')!;
  assert.equal(projectileAreaDamage(frog, 1040, 1), 1040);
  assert.deepEqual(areaRadii({ Name: 'growing-fixture', Radius: '300;600' }), [1, 2]);
  assert.throws(() => areaRadii({ Name: 'invalid-fixture', Radius: '300;bad' }));
  assert.equal(areaDurationSeconds({ Name: 'duration-fixture', TimeMs: '5999' }), 5.95);
});

test('Brock hits once, splashes a separate nearby enemy, and leaves the source delayed burn', () => {
  const match = fixture('brock'), direct = match.fighters[3], splash = match.fighters[4];
  Object.assign(direct, { x: 10, y: 16 }); Object.assign(splash, { x: 11.5, y: 16 });
  match.attack(match.player, direct, false); step(match, 0.5);
  assert.equal(direct.hp, 100000 - 1160);
  assert.equal(splash.hp, 100000 - 1160);
  const burn = match.areas.find(area => area.source.Name === 'BurnMainAttack')!;
  assert.ok(burn); assert.equal(burn.damage, 348);
  step(match, 0.5); assert.equal(direct.hp, 100000 - 1160);
  step(match, 0.5); assert.equal(direct.hp, 100000 - 1160 - 348);
});

test('Barley source puddle reaches beyond the former hardcoded radius and ticks twice without a character-name branch', () => {
  const match = fixture('barley'), enemy = match.fighters[3];
  match.player.brawler = { ...match.player.brawler, id: 'renamed-source-fixture' };
  match.attack(match.player, { x: 10, y: 15 }, false); match.step(RULES.tick);
  const aim = match.bullets[0].aim; Object.assign(enemy, { x: aim.x + 1.9, y: aim.y });
  step(match, 2.9);
  assert.equal(enemy.hp, 100000 - 1600);
  assert.equal(match.areas.filter(area => area.source.Name === 'Barley_def_atk').length, 0);
});

test('Dynamike Super obeys its fuse and source blast radius, and destroys a wall at the blast edge', () => {
  const match = fixture('dynamike'), enemy = match.fighters[3];
  match.attack(match.player, { x: 10, y: 17 }, true); match.step(RULES.tick);
  const aim = match.bullets[0].aim;
  Object.assign(enemy, { x: aim.x + 2.3, y: aim.y });
  match.grid.cells[Math.floor(aim.y)][Math.floor(aim.x + 2)] = 'M';
  step(match, 0.6); assert.equal(enemy.hp, 100000);
  step(match, 0.9); assert.equal(enemy.hp, 100000 - 2200);
  assert.equal(match.grid.code(aim.x + 2, aim.y), '.');
});

test('overlapping Barley Super puddles share their source immunity interval', () => {
  const match = fixture('barley'), enemy = match.fighters[3];
  match.player.brawler = { ...match.player.brawler, super: { ...match.player.brawler.super, ActiveTime: '150' } };
  match.attack(match.player, { x: 10, y: 16 }, true); match.step(RULES.tick);
  const bullet = match.bullets[0]; Object.assign(enemy, bullet.aim);
  match.bullets.push({ ...bullet, id: 1000000, hit: new Set() });
  for (let n = 0; n < 120 && !match.areas.length; n++) match.step(RULES.tick);
  assert.equal(match.areas.filter(area => area.source.Name === 'Barley_def_ulti').length, 2);
  assert.equal(enemy.hp, 100000 - 800);
  step(match, 1.02); assert.equal(enemy.hp, 100000 - 1600);
});

test('Spike and Grom spawn their own child projectile schemas, counts and ranges', () => {
  for (const [id, count, name, range] of [['spike', 6, 'CactusSpike', 13 / 3], ['grom', 4, 'CrossBomberProjectile2', 10 / 3]] as const) {
    const match = fixture(id); match.attack(match.player, { x: 10, y: 17 }, false);
    let children = match.bullets;
    for (let n = 0; n < 180; n++) { match.step(RULES.tick); children = match.bullets.filter(b => b.source.Name === name); if (children.length) break; }
    assert.equal(children.length, count, id);
    assert.ok(children.every(b => Math.abs(b.maxDistance - range) < 1e-10));
    assert.ok(children.every(b => b.source === DATA.schemas!.projectiles[name]));
  }
});

test('Crow poison uses its source duration/rate/damage and ends without a fourth tick', () => {
  const match = fixture('crow'), enemy = match.fighters[3]; Object.assign(enemy, { x: 10, y: 17 });
  match.attack(match.player, enemy, false); match.step(RULES.tick); match.bullets.splice(0, match.bullets.length, match.bullets[1]);
  step(match, 0.5); assert.equal(enemy.hp, 100000 - 320); assert.equal(enemy.statuses.length, 1);
  step(match, 3.1); assert.equal(enemy.hp, 100000 - 320 - 3 * 80); assert.equal(enemy.statuses.length, 0);
});

test('Byron ally and enemy status bindings heal or poison independently, including the immediate source tick', () => {
  for (const ally of [true, false]) {
    const match = fixture('byron'), target = match.fighters[ally ? 1 : 3];
    Object.assign(target, { x: 10, y: 17, hp: 50000, maxHp: 100000, lastCombat: 0, shield: ally ? 2 : 0 });
    match.attack(match.player, target, false); step(match, 0.5);
    assert.equal(target.hp, 50000 + (ally ? 380 : -380));
    step(match, 2.3); assert.equal(target.hp, 50000 + (ally ? 1140 : -1140));
    assert.equal(target.statuses.length, 0);
  }
});

test('Berry chains the impact into a persistent source healing/damage puddle', () => {
  const match = fixture('berry'), enemy = match.fighters[3], ally = match.fighters[1];
  match.attack(match.player, { x: 10, y: 16 }, false); match.step(RULES.tick);
  const aim = match.bullets[0].aim;
  Object.assign(enemy, { ...aim, x: aim.x + 0.5 }); Object.assign(ally, { ...aim, hp: 50000, lastCombat: 0 });
  for (let n = 0; n < 120 && !match.areas.some(a => a.source.Name === 'PainterAreaEffect'); n++) match.step(RULES.tick);
  assert.equal(enemy.hp, 100000 - 660); assert.equal(ally.hp, 50000 + 330);
  step(match, 1.02); assert.equal(enemy.hp, 100000 - 1320); assert.equal(ally.hp, 50000 + 660);
});

test('distance curves retain the source near/far behavior instead of applying maximum damage everywhere', () => {
  const piper = DATA.roster.find(b => b.id === 'piper')!.projectile, leon = DATA.roster.find(b => b.id === 'leon')!.projectile;
  assert.equal(projectileDamageMultiplier(piper, 0, 10), 0.2);
  assert.equal(projectileDamageMultiplier(piper, 8.5, 10), 1);
  assert.equal(projectileDamageMultiplier(leon, 1.5, 10), 1);
  assert.equal(projectileDamageMultiplier(leon, 10, 10), 0.35);
});

test('Spike applies the source absolute slow, refreshes it in the area and lets it expire after leaving', () => {
  const match = fixture('spike'), enemy = match.fighters[3];
  enemy.brawler = { ...enemy.brawler, character: { ...enemy.brawler.character, Speed: '1000' } };
  match.attack(match.player, { x: 10, y: 16 }, true); match.step(RULES.tick);
  const aim = match.bullets[0].aim; Object.assign(enemy, { x: aim.x + 2.3, y: aim.y });
  for (let n = 0; n < 120 && !enemy.statuses.length; n++) match.step(RULES.tick);
  assert.equal(enemy.statuses[0]?.source.Name, 'CactusUltiExplosionSlow');
  const start = enemy.y; enemy.path = [{ x: enemy.x, y: enemy.y + 2 }];
  step(match, 0.25); assert.ok(Math.abs(enemy.y - start - 0.5) < 1e-8);
  enemy.path = []; enemy.x += 10; step(match, 1.2);
  assert.equal(enemy.statuses.length, 0);
});

test('swept collision reaches the near target first even when the fighter array lists the farther target first', () => {
  const match = fixture('piper'), near = match.fighters[4], far = match.fighters[3];
  Object.assign(near, { x: 10, y: 18.8 }); Object.assign(far, { x: 10, y: 18.5 });
  match.attack(match.player, far, false); step(match, 0.1);
  assert.ok(near.hp < 100000); assert.equal(far.hp, 100000);
  assert.equal(segmentCircleContact({ x: 5, y: 0 }, 1, { x: 0, y: 0 }, { x: 10, y: 0 }), 0.4);
});

test('a close thrown cast lands at the caster without a nonfinite trajectory or a dropped attack', () => {
  const match = fixture('barley'), enemy = match.fighters[3]; Object.assign(enemy, { x: match.player.x + 1.9, y: match.player.y });
  match.attack(match.player, match.player, false); step(match, 0.1);
  assert.equal(enemy.hp, 100000 - 800);
  assert.equal(match.bullets.length, 0);
  assert.ok(!match.unresolvedEffects.size);
  assert.ok(match.areas.every(area => [area.x, area.y, area.radius].every(Number.isFinite)));
});

test('a victim before a wall is hit even when the same frame also crosses into the wall tile', () => {
  const match = fixture('piper'), enemy = match.fighters[3];
  Object.assign(enemy, { x: 10, y: 19.4 }); match.grid.cells[18][10] = 'M';
  match.attack(match.player, { x: 10, y: 15 }, false); match.step(0.05);
  assert.ok(enemy.hp < 100000); assert.equal(match.grid.cells[18][10], 'M');
});

test('cyclic area references terminate safely and remain visible in diagnostics', () => {
  const match = fixture('brock');
  const cycle = { Name: 'CycleFixture', Type: 'Effect', TimeMs: '0', ChainAreaEffect: 'CycleFixture' };
  (match as unknown as { data: GameData }).data = { ...DATA, areas: [...DATA.areas, cycle] };
  match.player.brawler = { ...match.player.brawler, projectile: { ...match.player.brawler.projectile, SpawnAreaEffectObject: cycle.Name, SpawnAreaEffectObject2: '' } };
  match.attack(match.player, { x: 10, y: 17 }, false); step(match, 2);
  assert.equal(match.areas.length, 0);
  assert.ok(match.unresolvedEffects.has('area:CycleFixture:capacity-or-cycle'));
  assert.ok(match.events.length <= RULES.maxEvents);
});
