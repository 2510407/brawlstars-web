import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {COMBAT_INTRO,CombatIntroClock,nativeIntroFrame,nativeIntroCountdownFrame} from '../../../src/ui/combat/combat-intro-controller';

const FIXTURE=JSON.parse(readFileSync(new URL('../../../../research/native/combat-intro/native-fixtures.json',import.meta.url),'utf8'));
test('intro clock, binary32 FMADD/frame selection and name window match3906 original ARM64 samples',()=>{
  assert.deepEqual(COMBAT_INTRO.build,FIXTURE.build);assert.equal(FIXTURE.clockFrames.length,3906);
  for(const row of FIXTURE.clockFrames){
    const {remaining,phase,frame,nameWindow}=nativeIntroFrame(row.milliseconds,row.variation,row.autobattle);
    assert.deepEqual({remaining,phase,frame,nameWindow},{remaining:row.remaining,phase:row.phase,frame:row.frame,nameWindow:row.nameWindow},`${row.variation}:${row.autobattle}:${row.milliseconds}`);
  }
});
test('countdown start/clamp follows141 original native instruction cases',()=>{
  assert.equal(FIXTURE.countdown.length,141);
  for(const c of FIXTURE.countdown){assert.equal(nativeIntroCountdownFrame(c.remaining,c.count),c.first);assert.equal(c.last,c.count-1);assert.equal(c.visible,true);}
});
test('intro sounds fire once on native intervals, pause holds, terminal state does not replay BRAWL',()=>{
  const clock=new CombatIntroClock(0),sounds:string[]=[];let last;
  for(let n=0;n<600;n++){last=clock.advance(1/60);sounds.push(...last.sounds);}
  assert.deepEqual(sounds,['Brawl_intro','Brawler_intro','Slugfest_go']);assert.ok(last?.finished);
  const state=clock.snapshot;assert.deepEqual(clock.advance(0),{...state,finished:true,sounds:[]});
  const jumped=new CombatIntroClock(6);assert.deepEqual(jumped.advance(10).sounds,['Brawl_intro','Brawler_intro','Slugfest_go']);
  assert.throws(()=>clock.advance(-1),/Invalid introduction/);assert.throws(()=>nativeIntroFrame(NaN,0),/Invalid native introduction/);
});
