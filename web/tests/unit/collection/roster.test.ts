import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import { RULES } from '../../../src/game/core/config';
import { distance } from '../../../src/game/core/math';
import type { Arena, GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: Arena = { Name: 'roster-test', TID: '', Map: '', displayName: 'Roster test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 25 }, () => '.'.repeat(21)) };

function scenario(id: string) {
  const match = new Match(DATA, ARENA, id, 'Normal', 31);
  for (const fighter of match.fighters) Object.assign(fighter, { x: 2, y: 2, shield: 0, cooldown: 999, nextThink: Infinity, path: [] });
  Object.assign(match.player, { x: 10.5, y: 13.5, cooldown: 0, superCharge: 0.4 });
  return match;
}

test('the roster contains every enabled APK hero, source rarity and animation bindings', () => {
  const report = JSON.parse(readFileSync(new URL('../../../../research/roster-evidence.json', import.meta.url), 'utf8'));
  assert.equal(DATA.roster.length, 111);
  assert.equal(report.excluded.length, 13);
  assert.deepEqual(report.failures, []);
  assert.equal(new Set(DATA.roster.map(b => b.id)).size, 111);
  for (const b of DATA.roster) {
    assert.equal(b.character.Disabled, '');
    assert.ok(b.name && b.rarity);
    assert.ok(Number.isInteger(b.rarityIndex) && b.rarityIndex! >= 0 && b.rarityIndex! <= 6);
    const model = report.models.find((m: { id: string }) => m.id === b.id);
    assert.ok(model.animations.includes(b.animationAliases!.idle));
    assert.ok(model.animations.includes(b.animationAliases!.walk));
    assert.ok(readFileSync(new URL(`../public${b.model}`, new URL("../../", import.meta.url))).subarray(0, 4).toString() === 'glTF');
  }
});

test('Jacky applies the source radial damage without creating a fabricated projectile', () => {
  const match = scenario('jacky');
  const enemy = match.fighters[3], ally = match.fighters[1];
  Object.assign(enemy, { x: 12, y: 13.5 }); Object.assign(ally, { x: 11, y: 13.5 });
  const hp = enemy.hp, alliedHp = ally.hp;
  assert.equal(match.attack(match.player, enemy, false), true);
  match.step(RULES.tick);
  const area = DATA.areas.find(a => a.Name === match.player.brawler.weapon.AreaEffectObject)!;
  assert.equal(enemy.hp, hp - Number(area.Damage));
  assert.equal(ally.hp, alliedHp);
  assert.equal(match.bullets.length, 0);
});

test('Mortis primary dash spends ammo, uses source range and does not destroy walls', () => {
  const match = scenario('mortis'), p = match.player;
  const origin = { x: p.x, y: p.y };
  assert.equal(match.attack(p, { x: p.x + 0.1, y: p.y }, false), true);
  assert.equal(p.ammo, 2);
  assert.equal(p.superCharge, 0.4);
  for (let i = 0; i < 30; i++) match.step(RULES.tick);
  assert.ok(Math.abs(distance(origin, p) - Number(p.brawler.weapon.CastingRange) / 3) < 0.001);
  const blocked = scenario('mortis');
  blocked.grid.cells[13][11] = 'M';
  blocked.attack(blocked.player, { x: 15, y: 13.5 }, false);
  for (let i = 0; i < 30; i++) blocked.step(RULES.tick);
  assert.equal(blocked.grid.cells[13][11], 'M');
  assert.ok(blocked.player.x < 11);
});

test('unresolved skill behaviors are recorded without emitting a substitute projectile', () => {
  const match = scenario('leon');
  match.player.brawler = { ...match.player.brawler, super: { ...match.player.brawler.super, BehaviorType: 'UnresolvedBehaviorForTest' } };
  match.player.superCharge = 1;
  assert.equal(match.attack(match.player, { x: 12, y: 13.5 }, true), false);
  assert.equal(match.player.superCharge, 1);
  assert.equal(match.bullets.length, 0);
  assert.ok(match.unresolvedSkills.has(match.player.brawler.super.Name));
});
