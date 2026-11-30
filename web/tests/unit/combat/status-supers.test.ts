import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Match} from '../../../src/game/core/match';
import {nativeStatusModifier,statusMoveSpeed,statusShieldDamage,statusSuperPlan} from '../../../src/game/combat/status-supers';
import type {Arena,CombatStatus,GameData} from '../../../src/game/core/types';

const DATA=JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json',import.meta.url),'utf8')) as GameData;
const NATIVE=JSON.parse(readFileSync(new URL('../../../../research/native/status-supers/native-fixtures.json',import.meta.url),'utf8'));
const ARENA: Arena={Name:'status-super-test',TID:'',Map:'',displayName:'Status Super',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:40},()=>'.'.repeat(40))};
const DT=1/60;
function fixture(id:string){const m=new Match(DATA,ARENA,id,'Normal',51);for(const f of m.fighters)Object.assign(f,{x:2,y:2,hp:10000,maxHp:10000,cooldown:9999,nextThink:Infinity,path:[],target:null,shield:0});Object.assign(m.player,{x:20,y:20,cooldown:0,superCharge:1});return m;}
function step(m:Match,seconds:number){for(let i=0;i<Math.round(seconds/DT);i++)m.step(DT);}

test('status additive/max grouping matches27 original ARM64 aggregation sequences',()=>{
  for(const r of NATIVE.aggregations){const statuses=r.entries.map(([stacking,value]:[boolean,number])=>({source:{Name:'fixture',Stacking:String(stacking),ShieldPercent:String(value)},remaining:1}));assert.equal(nativeStatusModifier(statuses,'ShieldPercent'),r.value);}
});

test('Bolt applies the exact shield status, consumes once and allows independent weapon activation',()=>{
  const m=fixture('bolt');assert.equal(m.attack(m.player,{x:20,y:10},true),true);assert.equal(m.player.superCharge,0);assert.equal(m.player.statuses[0].source.Name,'RockUltiDamageReduction');
  const before=m.player.hp;m.damage(m.player,1000,m.fighters[3].id);assert.equal(before-m.player.hp,700);
  step(m,.1);assert.equal(m.player.cooldown,0);assert.equal(m.attack(m.player,{x:20,y:10},false),true);assert.ok(!m.unresolvedSkills.has('RockWeapon'));step(m,4);assert.equal(m.player.statuses.length,0);
  const hp=m.player.hp;m.damage(m.player,1000,m.fighters[3].id);assert.equal(hp-m.player.hp,1000);
  assert.ok(!m.unresolvedSkills.has('RockUlti'));assert.ok(![...m.unresolvedEffects].some(s=>s.includes('RockUltiDamageReduction')));
});

test('Max follows the caster, grants only living allies/self, refreshes without stacking and stops on death',()=>{
  const m=fixture('max'),ally=m.fighters[1],enemy=m.fighters[3];Object.assign(ally,{x:23,y:20});Object.assign(enemy,{x:22,y:20});
  assert.ok(m.attack(m.player,{x:20,y:10},true));assert.equal(m.areas.length,1);assert.equal(m.areas[0].followOwner,m.player.id);
  assert.equal(m.player.statuses.length,1);assert.equal(ally.statuses.length,1);assert.equal(enemy.statuses.length,0);
  assert.equal(statusMoveSpeed(Number(m.player.brawler.character.Speed),m.player.statuses),Number(m.player.brawler.character.Speed)+300);
  step(m,.1);assert.equal(m.attack(m.player,{x:20,y:10},false),true);
  Object.assign(m.player,{x:21,y:21});step(m,.1);assert.equal(m.areas[0].x,m.player.x);assert.equal(m.areas[0].y,m.player.y);assert.equal(m.player.statuses.length,1);
  m.player.hp=0;m.player.respawn=99;step(m,.1);assert.equal(m.areas.length,0);
});

test('utility acquisition fails before charging or mutating game state when a required source row drifts',()=>{
  const data=structuredClone(DATA);data.schemas!.statuses!.RockUltiDamageReduction.DurationTicks='';const m=new Match(data,ARENA,'bolt','Normal',2);m.player.cooldown=0;m.player.superCharge=1;
  assert.equal(m.attack(m.player,{x:10,y:10},true),false);assert.equal(m.player.superCharge,1);assert.equal(m.player.statuses.length,0);assert.equal(m.events.length,0);assert.ok([...m.unresolvedEffects].some(s=>s.includes('source row mismatch')));
  const b=DATA.roster.find(b=>b.id==='max')!;assert.throws(()=>statusSuperPlan({...DATA,build:{...DATA.build,sha:'changed'}},b),/build mismatch/);
});

test('shield grouping keeps repeated nonstacking buffs at30 percent and excludes expired statuses',()=>{
  const source=DATA.schemas!.statuses!.RockUltiDamageReduction;
  const status={source,remaining:1} as CombatStatus;assert.equal(statusShieldDamage(1001,[status,status]),700);assert.equal(statusShieldDamage(1001,[{...status,remaining:0}]),1001);
});
