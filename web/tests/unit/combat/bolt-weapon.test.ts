import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Match} from '../../../src/game/core/match';
import {BOLT_WEAPON,boltWeaponModifier,boltWeaponPlan} from '../../../src/game/combat/bolt-weapon';
import type {Arena,GameData} from '../../../src/game/core/types';

const DATA=JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json',import.meta.url),'utf8')) as GameData;
const ARENA:Arena={Name:'bolt-weapon-test',TID:'',Map:'',displayName:'Bolt weapon',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:40},()=>'.'.repeat(40))};
const DT=1/60;
function fixture(data=DATA){const m=new Match(data,ARENA,'bolt','Normal',3);for(const f of m.fighters)Object.assign(f,{x:2+f.id,y:2,hp:10000,maxHp:10000,shield:0,cooldown:9999,nextThink:Infinity,path:[],lastCombat:0});Object.assign(m.player,{x:20,y:20,cooldown:0,superCharge:.5});return m;}
function step(m:Match,seconds:number){for(let i=0;i<Math.round(seconds/DT);i++)m.step(DT);}

test('Bolt weapon consumes one ammo, preserves Super charge and activates only its source status/effect',()=>{
  const m=fixture(),p=m.player;assert.equal(m.attack(p,{x:20,y:15},false),true);assert.equal(p.ammo,1);assert.equal(p.superCharge,.5);assert.equal(p.statuses.length,1);assert.equal(p.statuses[0].source.Name,BOLT_WEAPON.status.Name);assert.equal(p.statuses[0].remaining,.8);
  assert.equal(p.burst,null);assert.equal(p.dash,null);assert.equal(m.bullets.length,0);assert.equal(m.areas.length,0);assert.ok(m.events.some(e=>e.type==='shot'));assert.ok(m.events.some(e=>e.visual?.name==='RockWeapon'&&e.visual.trigger==='UseEffect'));
  assert.equal(m.attack(p,{x:20,y:15},false),false);assert.equal(p.ammo,1);
});

test('weapon cooldown, ammo recharge and refresh preserve one status and remove it at the source duration',()=>{
  const m=fixture(),p=m.player;m.attack(p,{x:20,y:15},false);step(m,.5);const ammo=p.ammo;assert.ok(ammo>1);assert.equal(m.attack(p,{x:20,y:15},false),true);assert.equal(p.ammo,ammo-1);assert.equal(p.statuses.length,1);assert.equal(p.statuses[0].remaining,.8);
  step(m,.8);assert.equal(p.statuses.length,0);assert.ok(!m.unresolvedSkills.has('RockWeapon'));assert.deepEqual([...m.unresolvedEffects],[]);
});

test('source buff modifies controlled local damage and Super gain only while active; complete collision controller remains separate',()=>{
  const m=fixture(),p=m.player,target=m.fighters[3];p.superCharge=0;m.attack(p,{x:20,y:15},false);const hp=target.hp;m.damage(target,500,p.id);assert.equal(hp-target.hp,1000);assert.equal(p.superCharge,375/4000);
  const status=p.statuses[0];assert.equal(boltWeaponModifier(740,[status,status],'DamageBoostPercent'),1480);assert.equal(boltWeaponModifier(250,[status,status],'UltiChargeBoostPercent'),375);
  step(m,.8);p.superCharge=0;const before=target.hp;m.damage(target,500,p.id);assert.equal(before-target.hp,500);assert.equal(p.superCharge,125/4000);
});

test('source row drift, malformed aim, resource shortage and stun reject activation before mutation',()=>{
  const changed=structuredClone(DATA);changed.schemas!.statuses!.RockWeaponDamageBoost.DamageBoostPercent='999';const m=fixture(changed),p=m.player;assert.equal(m.attack(p,{x:20,y:15},false),false);assert.equal(p.ammo,2);assert.equal(p.statuses.length,0);assert.equal(m.events.length,0);assert.ok([...m.unresolvedEffects].some(s=>s.includes('source row mismatch')));
  const valid=fixture();assert.equal(valid.attack(valid.player,{x:NaN,y:15},false),false);assert.equal(valid.player.ammo,2);
  valid.player.ammo=0;assert.equal(valid.attack(valid.player,{x:20,y:15},false),false);
  const stunned=fixture(),stun=Object.values(DATA.schemas!.statuses!).find(row=>row.FullStun?.toLowerCase()==='true')!;
  stunned.player.statuses.push({source:stun,owner:3,ultimate:false,remaining:1,tick:0,damage:0,healing:0,chargeScale:0});
  assert.equal(stunned.attack(stunned.player,{x:20,y:15},false),false);assert.equal(stunned.player.ammo,2);assert.equal(stunned.events.length,0);
  const other=structuredClone(DATA);other.build.sha='changed';assert.throws(()=>boltWeaponPlan(other,other.roster.find(b=>b.id==='bolt')!),/build mismatch/);
});

test('the Super and weapon retain independent active windows, while death and respawn clear both',()=>{
  const m=fixture(),p=m.player;p.superCharge=1;assert.ok(m.attack(p,{x:20,y:15},true));step(m,.1);assert.ok(m.attack(p,{x:20,y:15},false));assert.equal(p.statuses.length,2);
  p.hp=0;p.respawn=.01;step(m,.05);p.cooldown=0;assert.equal(p.statuses.length,0);assert.ok(m.attack(p,{x:20,y:15},false));assert.equal(p.statuses[0].source.Name,'RockWeaponDamageBoost');
});

test('mid-status source drift and charge overflow reject the whole damage operation before HP/events/charge change',()=>{
  const data=structuredClone(DATA),m=fixture(data),p=m.player,target=m.fighters[3];m.attack(p,{x:20,y:15},false);data.schemas!.statuses!.RockWeaponDamageBoost.UltiChargeBoostPercent='999';
  const before={hp:target.hp,charge:p.superCharge,events:m.events.length,damage:p.damageDealt};m.damage(target,500,p.id);
  assert.deepEqual({hp:target.hp,charge:p.superCharge,events:m.events.length,damage:p.damageDealt},before);assert.ok([...m.unresolvedEffects].some(s=>s.includes('modifier source snapshot changed')));
  const valid=fixture();const hp=valid.fighters[3].hp;valid.damage(valid.fighters[3],1e9,valid.player.id);assert.equal(valid.fighters[3].hp,hp);assert.equal(valid.player.damageDealt,0);assert.ok([...valid.unresolvedEffects].some(s=>s.includes('Invalid normal Super charge snapshot')));
  valid.damage(valid.fighters[3],500,valid.player.id,false,NaN);assert.equal(valid.fighters[3].hp,hp);assert.equal(valid.player.damageDealt,0);assert.ok([...valid.unresolvedEffects].some(s=>s.includes('Invalid damage charge scale')));
});
