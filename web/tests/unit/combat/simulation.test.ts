import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { RULES } from '../../../src/game/core/config';
import { Grid } from '../../../src/game/arena/grid';
import { Match } from '../../../src/game/core/match';
import { BALL_POLICY } from '../../../src/game/modes/brawl-ball';
import { distance } from '../../../src/game/core/math';
import { applyEffectiveCombatPatch } from '../../../src/platform/data/effective-combat-patch';
import type { Arena, GameData, InputState } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf-8')) as GameData;
const OPEN_ARENA: Arena = { Name: 'test', TID: 'test', displayName: 'Test', Map: 'test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 25 }, (_, y) => y === 23 ? '.....1....1....1.....' : y === 1 ? '.....2....2....2.....' : '.'.repeat(21)) };
const INPUT: InputState = { move: { x: 0, y: 0 }, aim: null, shoot: false, super: false, auto: false };

test('APK maps are rectangular and all brawlers have usable source data', () => {
  assert.equal(DATA.build.version, '70.647.1');
  assert.equal(DATA.roster.length, 111);
  assert.equal(DATA.maps.length, 40);
  for (const map of DATA.maps) {
    const grid = new Grid(map.rows, DATA.tiles);
    assert.ok(grid.width >= 21);
    assert.ok((grid.spawns.get('1')?.length ?? 0) >= (map.GameModeVariation === 'Showdown' ? 10 : 3));
  }
  for (const b of DATA.roster) {
    assert.ok(Number(b.character.Hitpoints) > 0);
    if (b.weapon.BehaviorType !== 'StatusEffect') assert.ok(Number(b.weapon.CastingRange) > 0, b.id);
    assert.ok(Number(b.weapon.RechargeTime) > 0 || !!b.weapon.SecondarySkill, b.id);
    if (b.weapon.Projectiles) assert.ok(Number(b.projectile.Speed) > 0, b.id);
  }
});

test('pathfinding routes around walls and stops at an unreachable target', () => {
  const grid = new Grid(['.....', '..M..', '..M..', '..M..', '.....'], DATA.tiles);
  const route = grid.path({ x: 0.5, y: 2.5 }, { x: 4.5, y: 2.5 });
  assert.ok(route.length > 4);
  for (const point of route) assert.equal(grid.fits(point.x, point.y), true);
  const closed = new Grid(['..I..', '..I..', '..I..', '..I..', '..I..'], DATA.tiles);
  assert.equal(closed.path({ x: 0.5, y: 2.5 }, { x: 4.5, y: 2.5 }).length, 0);
});

test('result statistics count applied damage and each death once, including an environmental death', () => {
  const match = new Match(DATA, OPEN_ARENA, 'shelly', 'Normal', 71);
  const owner = match.player, enemy = match.fighters[3];
  enemy.shield = 0;
  const hp = enemy.hp;
  match.damage(enemy, 100, owner.id);
  assert.equal(owner.damageDealt, 100);
  match.damage(enemy, hp * 2, owner.id);
  assert.equal(owner.damageDealt, hp);
  assert.equal(owner.kills, 1);
  assert.equal(enemy.deaths, 1);
  match.damage(enemy, hp, owner.id);
  assert.equal(owner.damageDealt, hp);
  assert.equal(enemy.deaths, 1);
  const other = match.fighters[4]; other.shield = 0;
  match.damage(other, other.hp, -1);
  assert.equal(other.deaths, 1);
  assert.equal(owner.kills, 1);
});

test('projectiles hit enemies, consume ammo, and leave teammates untouched', () => {
  const match = new Match(DATA, OPEN_ARENA, 'shelly', 'Normal', 1);
  const p = match.player;
  Object.assign(p, { x: 10.5, y: 13.5, shield: 0, cooldown: 0 });
  const target = match.fighters[3];
  Object.assign(target, { x: 10.5, y: 10.5, shield: 0, nextThink: Infinity });
  for (const f of match.fighters.slice(1)) { f.cooldown = 999; f.nextThink = Infinity; f.path = []; }
  const ally = match.fighters[1];
  Object.assign(ally, { x: 10.5, y: 12, shield: 0 });
  const enemyHp = target.hp;
  const allyHp = ally.hp;
  assert.equal(match.attack(p, target, false), true);
  assert.equal(p.ammo, 2);
  for (let i = 0; i < 30; i++) match.step(RULES.tick);
  assert.ok(target.hp < enemyHp);
  assert.equal(ally.hp, allyHp);
  assert.ok(p.superCharge > 0);
});

test('effective Android combat patch lowers Amber base attack damage before Match fires', () => {
  const data = structuredClone(DATA);
  applyEffectiveCombatPatch(data);
  applyEffectiveCombatPatch(data);
  assert.equal(DATA.roster.find(brawler => brawler.id === 'amber')?.weapon.Damage, '210');
  assert.equal(data.roster.find(brawler => brawler.id === 'amber')?.weapon.Damage, '180');
  assert.equal(data.schemas?.skills.FireDudeOverchargedWeapon.Damage, '180');
  assert.equal(DATA.schemas?.characters.FireDude.UltiChargeMul, '82');
  assert.equal(data.schemas?.characters.FireDude.UltiChargeMul, '94');
  assert.equal(data.roster.find(brawler => brawler.id === 'amber')?.character.UltiChargeMul, '94');
  assert.equal(data.schemas?.characters.FireDude.UltiChargeUltiMul, '40');
  assert.equal(data.schemas?.characters.JesterBox.Hitpoints, '1800');
  assert.equal(data.schemas?.skills.FutureGirlWeapon.Damage, '800');
  assert.equal(data.schemas?.projectiles.JesterProjectileOverchargeBuddy.SuperChargeScalePercent, '65');
  assert.equal(data.areas.find(area => area.Name === 'IceDudeGadgetIceGrenadeFreezeApply')?.CustomValue2, '400');

  const atomic = structuredClone(DATA);
  atomic.schemas!.skills.FutureGirlWeapon.Damage = '9999';
  assert.throws(() => applyEffectiveCombatPatch(atomic), /source mismatch/);
  assert.equal(atomic.schemas?.characters.FireDude.UltiChargeMul, '82');
  assert.equal(atomic.roster.find(brawler => brawler.id === 'amber')?.weapon.Damage, '210');

  const match = new Match(data, OPEN_ARENA, 'amber', 'Normal', 81);
  const player = match.player, enemy = match.fighters[3];
  Object.assign(player, { x: 10.5, y: 13.5, cooldown: 0, shield: 0 });
  Object.assign(enemy, { x: 10.5, y: 10.5, shield: 0, nextThink: Infinity });
  for (const fighter of match.fighters.slice(1)) { fighter.cooldown = 999; fighter.nextThink = Infinity; }
  assert.equal(match.attack(player, enemy, false), true);
  match.step(RULES.tick);
  assert.equal(match.bullets[0]?.damage, 180);

  const chargeMatch = new Match(data, OPEN_ARENA, 'amber', 'Normal', 82);
  const chargeOwner = chargeMatch.player;
  const chargeTarget = chargeMatch.fighters[3];
  chargeOwner.shield = chargeTarget.shield = 0;
  chargeMatch.damage(chargeTarget, 1000, chargeOwner.id);
  const regularCharge = chargeOwner.superCharge;
  chargeOwner.superCharge = 0;
  chargeMatch.damage(chargeTarget, 1000, chargeOwner.id, true);
  const superCharge = chargeOwner.superCharge;
  assert.ok(regularCharge > 0 && superCharge > 0);
  assert.ok(Math.abs(superCharge / regularCharge - 40 / 94) < 1e-9);
});

test('death drops gems, respawns, and preserves a partially charged Super', () => {
  const match = new Match(DATA, OPEN_ARENA, 'shelly', 'Normal', 3);
  const p = match.player;
  p.shield = 0; p.gems = 4; p.superCharge = 0.5;
  match.damage(p, 999999, 3);
  assert.equal(p.hp, 0);
  assert.equal(p.gems, 0);
  assert.equal(match.pickups.reduce((sum, item) => sum + item.amount, 0), 4);
  for (let i = 0; i < Math.ceil(match.respawnSeconds / RULES.tick) + 1; i++) match.step(RULES.tick);
  assert.ok(p.hp > 0);
  assert.ok(p.shield > 0);
  assert.equal(p.superCharge, 0.5);
});

test('Super requires a full charge and Poco heals from the extracted skill damage', () => {
  const match = new Match(DATA, OPEN_ARENA, 'poco', 'Normal', 3);
  const p = match.player;
  p.cooldown = 0;
  assert.equal(match.attack(p, p, true), false);
  p.superCharge = 1;
  p.hp = 100;
  assert.equal(match.attack(p, p, true), true);
  assert.equal(p.hp, 100, 'healing waits for source projectile contact');
  match.step(RULES.tick);
  assert.equal(p.hp, Math.min(p.maxHp, 100 + Number(p.brawler.super.Damage)));
  assert.equal(p.superCharge, 0);
});

test('Jessie and Nita summon their own APK-defined pets', () => {
  for (const id of ['jessie', 'nita']) {
    const match = new Match(DATA, OPEN_ARENA, id, 'Normal', 3);
    const p = match.player;
    p.cooldown = 0; p.superCharge = 1;
    assert.equal(match.attack(p, p, true), true);
    assert.equal(match.pets.length, 0, 'summon waits for the throw to land');
    match['burstStep'](p, RULES.tick);
    const delivery = match.bullets[0];
    match['stepBullets'](delivery.flightDuration);
    assert.equal(match.pets.length, 1);
    const pet = match.pets[0];
    assert.equal(pet.kind, id === 'jessie' ? 'turret' : 'bear');
    assert.equal(pet.maxHp, Number(DATA.pets.find(s => s.id === pet.kind)!.character.Hitpoints));
    assert.equal(pet.angle,p.angle);assert.equal(pet.moving,false);assert.equal(pet.attackSequence,0);
    const target=match.fighters.find(f=>f.team!==pet.team)!;
    for(const f of match.fighters)if(f!==target&&f.team!==pet.team)f.hp=0;
    target.x=pet.x+.5;target.y=pet.y;pet.cooldown=0;
    match['stepPets'](.05);assert.equal(pet.attackSequence,1);assert.equal(pet.angle,0);assert.equal(pet.moving,false);
    match['stepPets'](.05);assert.equal(pet.attackSequence,1);
    const before={x:pet.x,y:pet.y};target.x=pet.x+8;pet.cooldown=100;
    match['stepPets'](.05);
    assert.equal(pet.moving,pet.kind==='bear');
    if(pet.kind==='bear')assert.notDeepEqual({x:pet.x,y:pet.y},before);else assert.deepEqual({x:pet.x,y:pet.y},before);
  }
});

test('Gem Grab countdown cancels when the carrier drops below ten', () => {
  const match = new Match(DATA, OPEN_ARENA, 'shelly', 'Normal', 3);
  match.player.gems = 10;
  match.step(RULES.tick);
  assert.equal(match.countdownTeam, 0);
  for (let i = 0; i < 60; i++) match.step(RULES.tick);
  assert.ok(match.countdown < 15);
  match.player.gems = 0;
  match.step(RULES.tick);
  assert.equal(match.countdownTeam, -1);
  assert.equal(match.countdown, 15);
});

test('Showdown spawns ten separate players and APK crate positions', () => {
  const arena = DATA.maps.find(m => m.GameModeVariation === 'Showdown')!;
  const match = new Match(DATA, arena, 'shelly', 'Normal', 3);
  assert.equal(match.fighters.length, 10);
  assert.equal(new Set(match.fighters.map(f => f.team)).size, 10);
  assert.equal(new Set(match.fighters.map(f => `${f.x},${f.y}`)).size, 10);
  assert.equal(match.crates.length, match.grid.spawns.get('4')!.length);
  const p = match.player;
  p.shield = 0;
  match.damage(p, 999999, 1);
  match.step(RULES.tick);
  assert.ok(match.result);
  assert.equal(match.result.rank, 10);
});

test('all forty real maps complete deterministic bot simulations without invalid state', () => {
  for (const [index, arena] of DATA.maps.entries()) {
    const match = new Match(DATA, arena, DATA.roster[index].id, 'Hard', 200 + index);
    const maximumSeconds = match.timeLimit + (match.ball ? BALL_POLICY.overtimeSeconds + BALL_POLICY.goalPauseSeconds * (2 * match.ball.maxScore - 1) : 0) + 1;
    for (let tick = 0; tick < Math.ceil(maximumSeconds / RULES.tick) && !match.result; tick++) {
      const enemy = match.fighters.filter(f => f.hp > 0 && f.team !== match.player.team).sort((a, b) => distance(match.player, a) - distance(match.player, b))[0];
      match.step(RULES.tick, { ...INPUT, aim: enemy ?? null, shoot: true, super: match.player.superCharge >= 1 });
      if (tick % 60 === 0) for (const f of match.fighters) {
        assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.hp) && Number.isFinite(f.ammo), `${arena.Name}: fighter ${f.id} has nonfinite state`);
        assert.ok(f.x >= 0 && f.x < match.grid.width && f.y >= 0 && f.y < match.grid.height);
        assert.ok(f.ammo >= 0 && f.ammo <= Number(f.brawler.weapon.MaxCharge || 3));
      }
    }
    assert.ok(match.result, `${arena.Name} did not finish`);
    assert.ok(Number.isFinite(match.result.trophyChange));
    assert.ok(match.events.length <= RULES.maxEvents);
    console.log(`${arena.displayName}: ${match.result.victory ? 'win' : 'loss'}, ${match.result.duration.toFixed(1)}s, ${match.fighters.reduce((sum, f) => sum + f.kills, 0)} eliminations`);
  }
});
