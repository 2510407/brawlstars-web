import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { EffectShake, EffectShakeRandom, advanceEffectShake, effectShakeDuration, validateEffectShake, EFFECT_SHAKE } from '../../../src/render/effects/effect-shake';
import { applyCombatCamera } from '../../../src/render/combat/combat-camera';
import type { EffectManifest } from '../../../src/render/effects/effects-source';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData } from '../../../src/game/core/types';

const fixtures = JSON.parse(readFileSync('../research/native/effect-shake/native-fixtures.json','utf8'));
const manifest = JSON.parse(readFileSync('public/assets/effects/manifest.json','utf8')) as EffectManifest;
const close = (a:number,b:number,tolerance=1e-6) => assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);

test('all 1246 source FX shake/haptic bindings are pinned; build and value drift reject',()=>{
  validateEffectShake(manifest); assert.equal(Object.keys(EFFECT_SHAKE.effects).length,1246);
  for (const change of [(m:EffectManifest)=>{m.build.version='changed';},(m:EffectManifest)=>{m.effects.arcade_def_atk.shakeOwn++;},(m:EffectManifest)=>{delete m.effects.arcade_def_atk;}]) {
    const altered=structuredClone(manifest);change(altered);assert.throws(()=>validateEffectShake(altered));
  }
});

test('5200 original random results cover signed seeds, two full in-place twists and wrap',()=>{
  for(const row of fixtures.random){const random=new EffectShakeRandom(row.seed);assert.deepEqual(row.values.map(()=>random.next()),row.values);}
});

test('native own/others selection, duration conversion and max aggregation',()=>{
  for(const row of fixtures.selections){
    assert.equal(row.selected,row.values[row.own?0:1]);assert.equal(row.pendingAfter,0);
    if(row.values.some((v:number)=>v<0)){assert.throws(()=>effectShakeDuration({shakeOwn:row.values[0],shakeOthers:row.values[1]},row.own));continue;}
    const duration=effectShakeDuration({shakeOwn:row.values[0],shakeOthers:row.values[1]},row.own);
    if(row.manager&&!row.suppressed)assert.equal(duration,row.remaining);else assert.equal(row.remaining,0);
  }
  const shake=new EffectShake(()=>0);shake.request(.2);shake.request(.1);shake.request(.3);
  assert.equal(shake.diagnostics.remaining,Math.fround(.3));
});

test('27 source scene updates match pre-decay radius, direction, zero time and final pulse',()=>{
  for(const seed of [0,1,0xffffffff]){
    const random=new EffectShakeRandom(seed);let remaining=0;
    for(const row of fixtures.steps.filter((row:{seed:number})=>row.seed===seed)){
      for(const request of row.requests)remaining=Math.max(remaining,Math.fround(request));
      if(row.dt<0){assert.throws(()=>advanceEffectShake(remaining,row.dt,()=>random.next()));continue;}
      const next=advanceEffectShake(remaining,row.dt,()=>random.next());
      [next.remaining,next.x,next.y].forEach((v,i)=>close(v,row.after[i]));remaining=next.remaining;
    }
  }
});

test('source shake translates normal camera eye and target in both viewport orientations',()=>{
  for(const row of fixtures.cameras){
    const camera=new PerspectiveCamera(),target=new Vector3();
    applyCombatCamera(camera,row.width,row.height,{x:row.focus[0],y:row.focus[1]},target,row.zoom,{x:row.shake[0],y:row.shake[1]});
    [target.x*300,-target.z*300,target.y*300].forEach((v,i)=>close(v,row.target[i],.003));
    [camera.position.x*300,-camera.position.z*300,camera.position.y*300].forEach((v,i)=>close(v,row.eye[i],.006));
  }
});

test('invalid clocks/random/request discard full state and recover; zero time consumes no random',()=>{
  let count=0,bad=false;const shake=new EffectShake(()=>{count++;return bad?10000:0;});
  shake.request(.2);assert.deepEqual(shake.update(0),{x:0,y:0});assert.equal(count,0);
  shake.update(.01);assert.equal(count,1);bad=true;assert.equal(shake.update(.01),null);
  assert.equal(shake.diagnostics.remaining,0);assert.equal(shake.diagnostics.x,0);assert.match(shake.diagnostics.failure!,/random/);
  bad=false;shake.request(.2);assert.ok(shake.update(.01));assert.equal(shake.request(NaN),false);assert.equal(shake.diagnostics.remaining,0);
  assert.equal(shake.update(-1),null);assert.throws(()=>effectShakeDuration({shakeOwn:NaN,shakeOthers:0},true));
});

test('actual local,ally and enemy projectile expiry preserves actor ownership in queued events',()=>{
  const data=JSON.parse(readFileSync('public/assets/game-data.json','utf8')) as GameData;
  const arena:Arena={Name:'shake-owner-test',TID:'',Map:'',displayName:'Owner',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:40},()=>'.'.repeat(40))};
  for(const actorId of [0,1,3]){
    const match=new Match(structuredClone(data),arena,'colt','Normal',3);
    for(const f of match.fighters)Object.assign(f,{x:2,y:2,hp:10000,maxHp:10000,shield:0,cooldown:9999,nextThink:Infinity,path:[],lastCombat:0});
    const actor=match.fighters.find(f=>f.id===actorId)!;Object.assign(actor,{x:20,y:20,brawler:match.player.brawler,ammo:3,cooldown:0});
    assert.equal(match.attack(actor,{x:20,y:10},false),true);
    for(let i=0;i<180;i++)match.step(1/60);
    assert.equal(match.bullets.length,0);
    const events=match.events.filter(e=>e.visual?.kind==='projectile');assert.ok(events.length>0);
    assert.ok(events.every(e=>e.visual?.ownerId===actorId));
  }
});
