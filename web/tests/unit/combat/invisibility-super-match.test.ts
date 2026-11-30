import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: Arena = { Name: 'invisibility-test', Map: '', displayName: 'Invisibility', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 40 }, () => '.'.repeat(40)) };
function fixture() {
  const m = new Match(DATA, ARENA, 'leon', 'Normal', 91);
  for (const f of m.fighters) Object.assign(f, { x: 2, y: 2, hp: 10000, maxHp: 10000, cooldown: 9999, nextThink: Infinity, path: [], target: null, shield: 0, lastCombat: 100 });
  Object.assign(m.player, { x: 20, y: 20, cooldown: 0, superCharge: 1 });
  return m;
}
function step(m: Match, seconds: number) { for (let i = 0; i < Math.round(seconds * 60); i++) m.step(1 / 60); }
const aim = { x: 20, y: 10 };

test('Leon activates for six seconds without ammo cost or primary attack pose, then expires', () => {
  const m = fixture(), f = m.player, ammo = f.ammo, attackTime = f.attackTime;
  assert.equal(m.attack(f, aim, true), true);
  assert.equal(f.ammo, ammo); assert.equal(f.superCharge, 0); assert.equal(f.attackTime, attackTime);
  assert.equal(m.skillInvisibility.get(f.id)?.remaining, 6);
  assert.equal(m.visible(m.fighters[1], f), true);
  assert.equal(m.visible(m.fighters[3], f), false, 'recent activation combat time must not reveal to distant enemies');
  assert.ok(m.events.some(e => e.visual?.kind === 'attack' && e.visual.role === 'super' && e.visual.trigger === 'UseEffect'));
  step(m, 5.9); assert.ok(m.skillInvisibility.has(f.id));
  step(m, .1); assert.equal(m.skillInvisibility.has(f.id), false);
  assert.equal(m.visible(m.fighters[3], f), true);
});

test('local proximity disclosure is shared with living teammates and does not cancel invisibility', () => {
  const m = fixture(), f = m.player, observer = m.fighters[3], scout = m.fighters[4];
  m.attack(f, aim, true);
  Object.assign(scout, { x: 23.9, y: 20 });
  assert.equal(m.visible(observer, f), true);
  assert.ok(m.skillInvisibility.has(f.id));
  scout.x = 24.1; assert.equal(m.visible(observer, f), false);
  scout.x = 23; scout.hp = 0; assert.equal(m.visible(observer, f), false);
});

test('damage preserves the active skill; only a successful attack breaks it', () => {
  const m = fixture(), f = m.player;
  m.attack(f, aim, true);
  m.damage(f, 100, m.fighters[3].id);
  assert.ok(m.skillInvisibility.has(f.id));
  assert.equal(m.attack(f, aim, false), false, 'activation cooldown rejects this attack');
  assert.ok(m.skillInvisibility.has(f.id));
  step(m, .1);
  f.ammo = 0; assert.equal(m.attack(f, aim, false), false);
  assert.ok(m.skillInvisibility.has(f.id));
  f.ammo = 1; assert.equal(m.attack(f, aim, false), true);
  assert.equal(m.skillInvisibility.has(f.id), false);
});

test('death and respawn remove the state, and invalid source snapshots spend nothing', () => {
  const m = fixture(), f = m.player;
  m.attack(f, aim, true); m.damage(f, 1000000, m.fighters[3].id);
  assert.equal(m.skillInvisibility.has(f.id), false);
  step(m, 5.1); assert.ok(f.hp > 0); assert.equal(m.skillInvisibility.has(f.id), false);
  f.cooldown = 0; f.superCharge = 1;
  f.brawler = { ...f.brawler, super: { ...f.brawler.super, ActiveTime: '6001' } };
  const events = m.events.length, ammo = f.ammo;
  assert.equal(m.attack(f, aim, true), false);
  assert.equal(f.superCharge, 1); assert.equal(f.ammo, ammo); assert.equal(m.events.length, events);
  assert.equal(m.skillInvisibility.has(f.id), false);
});

test('invalid effect bindings and nonfinite aim leave activation and attack state untouched', () => {
  const m = fixture(), f = m.player;
  const events = m.events.length;
  assert.equal(m.attack(f, { x: NaN, y: 10 }, true), false);
  assert.equal(f.superCharge, 1); assert.equal(m.events.length, events);
  assert.equal(m.skillInvisibility.size, 0);
  assert.equal(m.attack(f, aim, true), true);
  step(m, .1);
  f.brawler = { ...f.brawler, skinConf: { ...f.brawler.skinConf, Name: 'wrong-source' } };
  const ammo = f.ammo;
  assert.equal(m.attack(f, aim, false), false);
  assert.equal(f.ammo, ammo); assert.ok(m.skillInvisibility.has(f.id));
});
