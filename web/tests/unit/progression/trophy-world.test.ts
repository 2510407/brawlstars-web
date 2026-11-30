import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { claimReward, modeUnlocked, readProgression, validateLedger } from '../../../src/platform/progression/progression';
import { validateTrophyWorld, TROPHY_BUILD, type TrophyWorldData } from '../../../src/ui/progression/trophy-world-data';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeTrophyPart, trophyFrame } from '../../../src/ui/progression/native-trophy-world';

const data=JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json',import.meta.url),'utf8')) as TrophyWorldData;
test('all authored road slots cover the source milestones and all 45 tier boundaries',()=>{
  validateTrophyWorld(data,TROPHY_BUILD.sha);
  assert.equal(data.parts.flatMap(p=>p.milestones).length,771);
  assert.deepEqual(data.parts.flatMap(p=>p.milestones.map(s=>s.index)),Array.from({length:771},(_,i)=>i));
  for(const change of [d=>d.build.sha='wrong',d=>d.parts[4].left++,d=>d.milestones[770].TrophyCount='99999',d=>d.sceneHashes.trophy_world_1='wrong'] as ((d:TrophyWorldData)=>void)[]){const copy=structuredClone(data);change(copy);assert.throws(()=>validateTrophyWorld(copy,TROPHY_BUILD.sha));}
});
test('native progression interpolation clamps each independently sampled track',()=>{
  assert.deepEqual([-2,0,5,10,12].map(v=>trophyFrame(v,0,10,100)),[0,0,49,99,99]);
  assert.equal(trophyFrame(10,10,15,100),0);assert.equal(trophyFrame(15,10,15,100),99);
});
test('legacy profiles start an empty wallet; corrupt or foreign ledgers remain invalid',()=>{
  const empty=readProgression(undefined)!;assert.deepEqual(Object.values(empty.balances),[0,0,0,0,0]);assert.deepEqual(empty.claimed,[]);
  for(const value of [null,{...empty,build:'other'},{...empty,claimed:[1,1]},{...empty,claimed:[2]},{...empty,balances:{...empty.balances,Coins:NaN}},{...empty,balances:{...empty.balances,Credits:-1}}])assert.equal(readProgression(value),null);
  assert.throws(()=>validateLedger({...empty,claimed:Array.from({length:11},(_,i)=>i+1)},data.milestones));
});
test('only the next reached deterministic reward credits the wallet, exactly once',()=>{
  let ledger=readProgression(undefined)!;const before=JSON.stringify(ledger);
  for(const [index,peak]of [[1,0],[1,null],[2,15]]as const)assert.throws(()=>claimReward(ledger,data.milestones,index,peak));assert.equal(JSON.stringify(ledger),before);
  for(const index of [1,2,3])ledger=claimReward(ledger,data.milestones,index,1000);
  assert.deepEqual(ledger.balances,{Coins:200,PowerPoints:200,Credits:0,Bling:0,Diamonds:0});assert.equal(ledger.localRecruitment?.fame,160);
  assert.deepEqual(ledger.claimed,[1,2,3]);const claimed=JSON.stringify(ledger);
  assert.throws(()=>claimReward(ledger,data.milestones,3,1000));assert.throws(()=>claimReward(ledger,data.milestones,4,19),/not been reached/);assert.equal(JSON.stringify(ledger),claimed);
  assert.equal(modeUnlocked('BrawlBall',ledger),false);
  const unlocked=claimReward(ledger,data.milestones,4,20);assert.equal(modeUnlocked('BrawlBall',unlocked),true);assert.deepEqual(unlocked.balances,ledger.balances);assert.deepEqual(ledger.claimed,[1,2,3]);
  ledger=claimReward(unlocked,data.milestones,5,30);assert.equal(ledger.balances.PowerPoints,300);
  const daily=claimReward(ledger,data.milestones,6,40);assert.deepEqual(daily.balances,ledger.balances);
  for(const index of [7,8,9,10])ledger=claimReward(index===7?daily:ledger,data.milestones,index,75);
  assert.throws(()=>claimReward(ledger,data.milestones,11,1000),/draw is unavailable/);
});
test('reward receipt and balances commit together; quota, duplicate tabs and reload are checked',async()=>{
  let saved:string|null=null,fail=false;
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>saved,setItem:(_key:string,value:string)=>{if(fail)throw new Error('quota');saved=value;}}});
  try{
    const store=new ProfileStore();store.value.statistics.highestTrophies=15;store.value.trophies.shelly=15;store.save();
    const other=new ProfileStore(),before=JSON.stringify(store.value);fail=true;
    await assert.rejects(store.claimTrophyReward(data.milestones,1),/Could not save/);assert.equal(JSON.stringify(store.value),before);fail=false;
    const results=await Promise.allSettled([store.claimTrophyReward(data.milestones,1),other.claimTrophyReward(data.milestones,1)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.deepEqual(store.value.progression?.claimed,[1]);
    const reload=new ProfileStore();assert.equal(reload.value.progression?.balances.PowerPoints,200);await reload.claimTrophyReward(data.milestones,2);assert.equal(reload.value.progression?.balances.Coins,200);
    await assert.rejects(store.claimTrophyReward(data.milestones,2),/another tab/);
    saved=JSON.stringify({...reload.value,progression:{...reload.value.progression,claimed:[2]}});const corrupt=new ProfileStore();assert.equal(corrupt.value.progression,null);await assert.rejects(corrupt.claimTrophyReward(data.milestones,1),/invalid/);
  }finally{if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else Reflect.deleteProperty(globalThis,'localStorage');}
});

test('all 45 composed road parts resolve source reward frames and every nested SVG reference',()=>{
  const common=new NativeUI(JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/ui.json',import.meta.url),'utf8')) as NativeData);
  const texts=JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json',import.meta.url),'utf8'));
  const assets={trophyWorld:{native:common,minimap:common,data},texts,state:NativeAssets.prototype.state} as NativeAssets;
  const store=new ProfileStore(),width=Object.getOwnPropertyDescriptor(globalThis,'innerWidth'),height=Object.getOwnPropertyDescriptor(globalThis,'innerHeight');
  Object.defineProperty(globalThis,'innerWidth',{configurable:true,value:1440});Object.defineProperty(globalThis,'innerHeight',{configurable:true,value:900});
  const graphs=new Map<string,NativeUI>();let rewards=0;
  try{
    for(const part of data.parts){
      if(!graphs.has(part.source))graphs.set(part.source,new NativeUI(JSON.parse(readFileSync(new URL(`../public/assets/native/${part.source}/ui.json`,new URL("../../", import.meta.url)),'utf8')) as NativeData));
      const svg=nativeTrophyPart(assets,store,part,graphs.get(part.source)!);
      assert.ok(!/NaN|Infinity/.test(svg),part.name);
      const ids=new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
      for(const ref of svg.matchAll(/(?:href="#|url\(#)([^"\)]+)/g))assert.ok(ids.has(ref[1]),`${part.name}: ${ref[1]}`);
      rewards += [...svg.matchAll(/data-milestone="/g)].length;
    }
    assert.equal(rewards,770);
  }finally{
    if(width)Object.defineProperty(globalThis,'innerWidth',width);else Reflect.deleteProperty(globalThis,'innerWidth');
    if(height)Object.defineProperty(globalThis,'innerHeight',height);else Reflect.deleteProperty(globalThis,'innerHeight');
  }
});
