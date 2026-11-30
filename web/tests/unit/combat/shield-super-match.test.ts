import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: Arena = { Name: 'shield-super-test', Map: '', displayName: 'Shield Super', GameModeVariation: 'GemGrab', LocationTheme: 'Default',
  rows: Array.from({length:40}, () => '.'.repeat(40)) };
function fixture() {
  const m = new Match(DATA, ARENA, 'rosa', 'Normal', 91);
  for (const f of m.fighters) Object.assign(f, {x:2,y:2,hp:10000,maxHp:10000,cooldown:9999,nextThink:Infinity,path:[],target:null,shield:0,lastCombat:100});
  Object.assign(m.player, {x:20,y:20,cooldown:0,superCharge:1});
  return m;
}
function step(m: Match, seconds: number) { for (let i=0; i<Math.round(seconds*60); i++) m.step(1/60); }

test('Rosa activates the source shield, takes reduced damage and can attack during its active window', () => {
  const m=fixture(), f=m.player, ammo=f.ammo, attackTime=f.attackTime;
  assert.equal(m.attack(f,{x:20,y:10},true),true);
  assert.equal(f.superCharge,0); assert.equal(f.ammo,ammo); assert.equal(f.shield,0);
  assert.equal(f.attackTime,attackTime,'defensive activation must not restart the primary attack presentation clock');
  assert.equal(m.skillShields.get(f.id)?.remaining,4); assert.equal(m.skillShields.get(f.id)?.percent,70);
  const hp=f.hp; m.damage(f,1000,m.fighters[3].id); assert.equal(hp-f.hp,300);
  assert.ok(m.events.some(event=>event.visual?.kind==='attack' && event.visual.role==='super' && event.visual.trigger==='UseEffect'));
  step(m,.1); assert.equal(m.attack(f,{x:20,y:10},false),true);
  assert.ok(m.skillShields.has(f.id));
  step(m,3.9); assert.equal(m.skillShields.has(f.id),false);
  const after=f.hp; m.damage(f,1000,m.fighters[3].id); assert.equal(after-f.hp,1000);
  assert.ok(!m.unresolvedSkills.has('RosaUlti'));
});

test('Shield refresh uses the local replacement policy and death removes the active state', () => {
  const m=fixture(), f=m.player;
  assert.equal(m.attack(f,{x:20,y:10},true),true); step(m,1);
  f.superCharge=1; assert.equal(m.attack(f,{x:20,y:10},true),true);
  assert.equal(m.skillShields.get(f.id)?.remaining,4);
  m.damage(f,1000000,m.fighters[3].id);
  assert.equal(f.hp,0); assert.equal(m.skillShields.has(f.id),false);
  step(m,5.1); assert.ok(f.hp>0); assert.equal(m.skillShields.has(f.id),false);
});

test('Rejected Shield source snapshots and incomplete charge do not spend resources or emit effects', () => {
  const m=fixture(), f=m.player;
  f.superCharge=.9; assert.equal(m.attack(f,{x:20,y:10},true),false); assert.equal(f.superCharge,.9);
  f.superCharge=1; f.brawler={...f.brawler,super:{...f.brawler.super,MsBetweenAttacks:'71'}};
  const events=m.events.length, ammo=f.ammo;
  assert.equal(m.attack(f,{x:20,y:10},true),false);
  assert.equal(f.superCharge,1); assert.equal(f.ammo,ammo); assert.equal(m.events.length,events);
  assert.equal(m.skillShields.size,0);
});
