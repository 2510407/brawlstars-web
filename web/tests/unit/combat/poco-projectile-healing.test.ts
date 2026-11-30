import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Match} from '../../../src/game/core/match';
import {RULES} from '../../../src/game/core/config';
import type {Arena, GameData} from '../../../src/game/core/types';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json',import.meta.url),'utf8')) as GameData;
const arena: Arena = {Name:'poco-delivery',TID:'',Map:'',displayName:'Poco delivery',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:31},()=>'.'.repeat(31))};
function fixture(id = 'poco') {
  const match = new Match(data,arena,id,'Normal',61);
  for (const f of match.fighters) Object.assign(f,{x:2,y:2,hp:4000,maxHp:10000,shield:0,cooldown:9999,nextThink:Infinity,path:[],lastCombat:0});
  Object.assign(match.player,{x:10,y:20,cooldown:0,superCharge:1});
  return match;
}
function step(match: Match, seconds: number) {
  for(let n=0;n<Math.round(seconds/RULES.tick);n++)match.step(RULES.tick);
}

test('Poco Super emits its three source projectiles and heals on contact instead of activation radius',()=>{
  const match=fixture(), front=match.fighters[1], behind=match.fighters[2], enemy=match.fighters[3];
  Object.assign(front,{x:10,y:14});Object.assign(behind,{x:10,y:25});Object.assign(enemy,{x:10,y:14});
  assert.equal(match.attack(match.player,front,true),true);
  assert.equal(front.hp,4000);assert.equal(behind.hp,4000);assert.equal(match.player.hp,4000);
  step(match,RULES.tick);
  assert.equal(match.bullets.length,3);
  for(const b of match.bullets) {
    assert.equal(b.source.Name,'DeadMariachiUltiProjectile');
    assert.ok(Math.abs(Math.hypot(b.vx,b.vy)-5000/RULES.unitsPerTile)<1e-10);
    assert.equal(b.radius,400/RULES.unitsPerTile);
  }
  assert.equal(front.hp,4000,'a distant ally waits for the wave');
  step(match,.5);
  assert.equal(front.hp,6100);assert.equal(behind.hp,4000);assert.equal(enemy.hp,4000);
  assert.equal(match.player.hp,6100,'the source wave permits its owner');
});

test('healing contacts share the source single-projectile hit identity, with a fresh identity per cast',()=>{
  const match=fixture(), ally=match.fighters[1];Object.assign(ally,{x:10,y:18});
  match.attack(match.player,ally,true);step(match,.1);
  assert.equal(ally.hp,6100,'overlapping sibling pellets heal once');
  assert.equal(match.bullets[0].hit,match.bullets[1].hit);
  const first=match.bullets[0].hit;
  Object.assign(match.player,{cooldown:0,superCharge:1});
  match.attack(match.player,ally,true);step(match,.1);
  assert.equal(ally.hp,8200,'a second cast can heal the ally again');
  assert.notEqual(match.bullets.at(-1)!.hit,first);
});

test('Poco healing wave follows source PassesEnvironment and caps the existing local health model',()=>{
  const match=fixture(), ally=match.fighters[1];Object.assign(ally,{x:10,y:14,hp:9500});
  match.grid.cells[17].fill('M');
  assert.equal(match.grid.blocked(10,17,true),true);
  match.attack(match.player,ally,true);step(match,.65);
  assert.equal(ally.hp,10000);
  assert.equal(match.grid.cells[17][10],'M','the healing wave does not destroy the wall');
});

test('ordinary Poco attacks damage once per volley and do not heal allies',()=>{
  const match=fixture(), ally=match.fighters[1],enemy=match.fighters[3];
  Object.assign(ally,{x:10,y:18});Object.assign(enemy,{x:10,y:16});
  const damage=Number(match.player.brawler.weapon.Damage);
  match.attack(match.player,enemy,false);step(match,.5);
  assert.equal(ally.hp,4000);assert.equal(match.player.hp,4000);
  assert.equal(enemy.hp,4000-damage);
});

test('successive Rosa punches use separate volley identities',()=>{
  const match=fixture('rosa'), enemy=match.fighters[3];Object.assign(enemy,{x:10,y:18});
  const damage=Number(match.player.brawler.weapon.Damage);
  match.attack(match.player,enemy,false);step(match,.4);
  assert.equal(enemy.hp,4000-2*damage);
});

test('a healing projectile preserves an independently authored ally status',()=>{
  const match=fixture(), ally=match.fighters[1],enemy=match.fighters[3];Object.assign(ally,{x:10,y:18});Object.assign(enemy,{x:10,y:18});
  match.player.brawler={...match.player.brawler,superProjectile:{...match.player.brawler.superProjectile,StatusEffectAlly:'SnakeOilHot'}};
  match.attack(match.player,ally,true);step(match,.1);
  assert.ok(ally.hp>6100,'the separate status can apply its own initial heal');
  assert.ok(ally.statuses.some(s=>s.source.Name==='SnakeOilHot'));
  assert.equal(enemy.hp,4000,'an ally status does not turn a healing-only wave into enemy damage');
});
