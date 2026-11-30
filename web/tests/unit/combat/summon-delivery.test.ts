import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Match} from '../../../src/game/core/match';
import type {Arena, GameData} from '../../../src/game/core/types';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json',import.meta.url),'utf8')) as GameData;
const arena: Arena = {Name:'summon-delivery',TID:'',Map:'',displayName:'Summon delivery',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:31},()=>'.'.repeat(31))};
function fixture(id:string) {
  const match = new Match(data,arena,id,'Normal',71);
  for(const f of match.fighters) Object.assign(f,{x:2,y:2,cooldown:9999,nextThink:Infinity,shield:0});
  Object.assign(match.player,{x:10,y:20,cooldown:0,superCharge:1});
  return match;
}
for(const id of ['jessie','nita']) {
  test(`${id} carries its source summon to the exact aimed landing point`,()=>{
    const m=fixture(id), p=m.player, aim={x:10,y:16};
    if(id==='nita') m.grid.cells[18].fill('M');
    assert.equal(m.attack(p,aim,true),true);
    assert.equal(m.pets.length,0);
    m['burstStep'](p,.05);
    assert.equal(m.bullets.length,1);
    const b=m.bullets[0];
    assert.equal(b.source.Name,p.brawler.super.Projectiles);
    assert.equal(b.source.Indirect,'true');
    assert.deepEqual(b.aim,aim,'no invented scatter on the single summon throw');
    assert.equal(m.events.filter(e=>e.visual?.kind==='summon').length,0);
    m['stepBullets'](b.flightDuration/2);
    assert.equal(m.pets.length,0,'the actor does not exist during flight');
    m['stepBullets'](b.flightDuration/2);
    assert.equal(m.pets.length,1);
    assert.equal(m.bullets.length,0);
    const pet=m.pets[0];
    assert.equal(data.pets.find(row=>row.id===pet.kind)!.character.Name,p.brawler.super.SummonedCharacters);
    assert.equal(pet.owner,p.id);assert.equal(pet.team,p.team);
    assert.deepEqual({x:pet.x,y:pet.y},{x:10.5,y:16.5},'local open-cell center at the aimed destination');
    if(id==='nita') assert.equal(m.grid.cells[18][10],'M','indirect throw crosses the wall without destroying it');
    assert.equal(m.events.filter(e=>e.visual?.kind==='summon'&&e.visual.trigger==='SpawnEffect').length,1);
  });
  test(`${id} keeps the earlier summon alive until the replacement lands`,()=>{
    const m=fixture(id),p=m.player;
    const cast=()=>{Object.assign(p,{cooldown:0,superCharge:1});assert.ok(m.attack(p,{x:10,y:16},true));m['burstStep'](p,.05);return m.bullets[0];};
    const first=cast();m['stepBullets'](first.flightDuration);
    const previous=m.pets[0];
    const second=cast();
    assert.ok(previous.hp>0);assert.equal(m.pets.length,1);
    m['stepBullets'](second.flightDuration);
    assert.equal(previous.hp,0);assert.equal(m.pets.filter(pet=>pet.hp>0).length,1);
    assert.equal(m.events.filter(e=>e.visual?.kind==='summon'&&e.visual.trigger==='DeathEffect').length,1);
  });
}
