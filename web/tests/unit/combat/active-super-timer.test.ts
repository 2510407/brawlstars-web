import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeSuperTimerFrame } from '../../../src/game/combat/active-super-timer';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData } from '../../../src/game/core/types';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const arena: Arena = { Name:'timer-test',Map:'',displayName:'Timer',GameModeVariation:'GemGrab',LocationTheme:'Default',rows:Array.from({length:40},()=>'.'.repeat(40)) };
for (const [id, active] of [['rosa',4],['leon',6]] as const) {
  test(`${id} source timer takes the inverted branch and hides without an active state`,()=>{
    const m=new Match(data,arena,id,'Normal',1),f=m.player;
    assert.equal(activeSuperTimerFrame(data,f),null);
    const state={skill:f.brawler.super,remaining:active};
    assert.equal(activeSuperTimerFrame(data,f,state),0);
    assert.equal(activeSuperTimerFrame(data,f,{...state,remaining:active/2}),50);
    assert.equal(activeSuperTimerFrame(data,f,{...state,remaining:.001}),99);
    assert.equal(activeSuperTimerFrame(data,f,{...state,remaining:0}),null);
    assert.throws(()=>activeSuperTimerFrame(data,f,{...state,remaining:NaN}));
    assert.throws(()=>activeSuperTimerFrame(data,f,{...state,remaining:active+1}));
    assert.throws(()=>activeSuperTimerFrame(data,f,{...state,skill:{...state.skill}}));
  });
}
