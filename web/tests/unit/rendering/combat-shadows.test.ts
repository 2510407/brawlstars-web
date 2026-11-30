import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {combatShadowScale,validateCombatShadows,COMBAT_SHADOW_BUILD as BUILD,type ShadowManifest} from '../../../src/render/combat/combat-shadows';
import {CombatTimeline,type CombatGraph} from '../../../src/render/combat/combat-clip';
import type {GameData} from '../../../src/game/core/types';

const data:GameData=JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json',import.meta.url),'utf8'));
const manifest:ShadowManifest=JSON.parse(readFileSync(new URL('../../../public/assets/combat-shadows/manifest.json',import.meta.url),'utf8'));
const entry=manifest.graphs[BUILD.source],graph:CombatGraph=JSON.parse(readFileSync(new URL('../public'+entry.path,new URL("../../", import.meta.url)),'utf8'));
const fixtures=JSON.parse(readFileSync(new URL('../../../../research/native/combat-shadows/native-fixtures.json',import.meta.url),'utf8'));

test('all 113 normal shadow bindings and five original ARM64 wrapper scales are retained',()=>{
  validateCombatShadows(manifest,data);assert.equal(Object.keys(manifest.characters).length,113);assert.equal(fixtures.nativeCodePatched,false);assert.equal(fixtures.emptyCarryableSkipsHeightBranch,true);
  for(const row of fixtures.radiusCases){const scale=combatShadowScale({CollisionRadius:String(row.radius),CarryableType:''});assert.equal(scale,row.shadowScale);assert.equal(row.shadowScale,row.floorScale);}
  for(const entity of [...data.roster,...data.pets])assert.equal(combatShadowScale(entity.character),1);
});
test('source shadow keeps its complete placement, multiply blend and original quarter-opacity tint',()=>{
  assert.deepEqual(graph.exports,{player_shadow:24299});assert.equal(Object.keys(graph.clips).length,1);assert.equal(Object.keys(graph.shapes).length,1);
  const timeline=new CombatTimeline(graph,graph.exports.player_shadow),parts=timeline.sample(0,0);assert.equal(parts.length,1);assert.equal(parts[0].blend,3);assert.deepEqual(parts[0].color,[255,255,255,64,0,0,0]);
  assert.deepEqual(parts,timeline.sample(100,0));assert.deepEqual(parts[0].matrix,[.3955078125,0,0,.3955078125,0,0]);
});
test('changed build, character, summon and graph bindings fail before acquisition commits',()=>{
  const wrong=structuredClone(manifest);wrong.build.version='unknown';assert.throws(()=>validateCombatShadows(wrong,data),/different APK/);
  const row=structuredClone(manifest);row.characters.shelly.CollisionRadius='999';assert.throws(()=>validateCombatShadows(row,data),/binding/);
  const pet=structuredClone(manifest);pet.summons.bear.skin='unknown';assert.throws(()=>validateCombatShadows(pet,data),/summon binding/);
  const path=structuredClone(manifest);path.graphs[BUILD.source].path='/wrong.json';assert.throws(()=>validateCombatShadows(path,data),/graph identity/);
  for(const value of ['', '0','NaN','1.2','-10'])assert.throws(()=>combatShadowScale({CollisionRadius:value,CarryableType:''}),/invalid/);
  assert.throws(()=>combatShadowScale({CollisionRadius:'120',CarryableType:'Ball'}),/invalid/);
});
