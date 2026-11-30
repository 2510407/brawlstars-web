import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {attackEffectBinding,attackEffectOffset,attackEffectPoint} from '../../../src/game/combat/attack-effects';
import {validateAttackEffects,type EffectManifest} from '../../../src/render/effects/effects-source';
import {Match} from '../../../src/game/core/match';
import type {Arena,GameData} from '../../../src/game/core/types';

const DATA=JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json',import.meta.url),'utf8')) as GameData;
const NATIVE=JSON.parse(readFileSync(new URL('../../../../research/native/attack-effects/native-fixtures.json',import.meta.url),'utf8'));
const MANIFEST=()=>JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json',import.meta.url),'utf8')) as EffectManifest;
const ARENA:Arena={Name:'attack-source-test',TID:'',Map:'',displayName:'Source attacks',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:40},()=>'.'.repeat(40))};
const CONFIG={dt:1/60,seconds:2};
function fixture(id:string){const m=new Match(structuredClone(DATA),ARENA,id,'Normal',3);for(const f of m.fighters)Object.assign(f,{x:2+f.id,y:2,hp:10000,maxHp:10000,shield:0,cooldown:9999,nextThink:Infinity,path:[],lastCombat:0});Object.assign(m.player,{x:20,y:20,cooldown:0,superCharge:1});return m;}

test('222 normal source selections match unchanged original ARM64 selector executions',()=>{
  for(const row of NATIVE.selections){const b=DATA.roster.find(b=>b.id===row.id)!;const binding=attackEffectBinding(DATA,b,row.role);for(const key of ['primary','secondary','use'] as const)assert.equal(binding[key],row[key],`${row.id}/${row.role}/${key}`);}
  validateAttackEffects(MANIFEST());
});

test('288 dual-muzzle positions match native integer helper executions for source offsets and both sides',()=>{
  for(const row of NATIVE.dualOffsets){const point=attackEffectOffset(row.degrees,row.forward,row.side,true,row.alternate);assert.deepEqual([point.x,point.y],row.point,JSON.stringify(row));}
  const b=DATA.roster.find(b=>b.id==='colt')!,binding=attackEffectBinding(DATA,b,'weapon');
  const a=attackEffectPoint({x:5,y:8},0,b.character,binding,0),z=attackEffectPoint({x:5,y:8},0,b.character,binding,1);
  assert.equal(a.offset.y,50);assert.equal(z.offset.y,-50);assert.equal(a.offset.x,291);assert.equal(a.x,5+291/300);
  assert.throws(()=>attackEffectPoint({x:NaN,y:0},0,b.character,binding,0),/Invalid attack effect origin/);
});

test('activation fires once and attack presentation follows each local burst step rather than each pellet',()=>{
  for(const id of ['shelly','colt','poco']){
    const m=fixture(id),p=m.player;assert.equal(m.attack(p,{x:20,y:12},false),true);const burst=p.burst!.remaining;
    for(let i=0;i<CONFIG.seconds/CONFIG.dt;i++)m.step(CONFIG.dt);
    const effects=m.events.filter(e=>e.visual?.kind==='attack');assert.equal(effects.filter(e=>e.visual!.trigger==='UseEffect').length,1,id);
    assert.equal(effects.filter(e=>e.visual!.trigger==='AttackEffect').length,burst,id);
    assert.ok(effects.filter(e=>e.type==='shot').every(e=>e.visual!.role==='weapon'),id);
    assert.deepEqual([...m.unresolvedEffects],[],id);
  }
});

test('charge and supported summon/heal Super branches produce separate activation and attack triggers',()=>{
  for(const id of ['bull','nita','jessie','poco']){
    const m=fixture(id);assert.equal(m.attack(m.player,{x:20,y:16},true),true,id);
    if(id!=='bull') {
      assert.deepEqual(m.events.filter(e=>e.visual?.kind==='attack').map(e=>e.visual!.trigger),['UseEffect']);
      m.step(CONFIG.dt);
    }
    assert.deepEqual(m.events.filter(e=>e.visual?.kind==='attack').map(e=>e.visual!.trigger),['UseEffect','AttackEffect'],id);
    assert.equal(m.player.superCharge,0,id);
  }
});

test('source/schema/manifest drift rejects before resources are spent and cancels a changed burst',()=>{
  const m=fixture('colt'),p=m.player;p.brawler.skinConf!.MainAttackEffect='changed';const ammo=p.ammo;
  assert.equal(m.attack(p,{x:20,y:12},false),false);assert.equal(p.ammo,ammo);assert.equal(m.events.length,0);assert.ok([...m.unresolvedEffects].some(x=>x.includes('source row mismatch')));
  const valid=fixture('colt');assert.ok(valid.attack(valid.player,{x:20,y:12},false));valid.player.brawler.weapon.AttackEffect='changed';valid.step(CONFIG.dt);assert.equal(valid.bullets.length,0);assert.equal(valid.player.burst,null);assert.equal(valid.events.filter(e=>e.type==='shot').length,0);
  const manifest=MANIFEST();delete manifest.attacks!.colt;assert.throws(()=>validateAttackEffects(manifest),/unresolved/);
  const modified=MANIFEST();modified.attacks!.colt.weapon.primary='changed';assert.throws(()=>validateAttackEffects(modified),/binding changed/);
  const changed=structuredClone(DATA);changed.build.sha='changed';assert.throws(()=>attackEffectBinding(changed,changed.roster[0],'weapon'),/build mismatch/);
});
