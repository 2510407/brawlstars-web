import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nativeModifierToggle } from '../../../src/platform/mapmaker/mapmaker-modifier-toggle';

interface NativeCase {
  case: string;
  index: number;
  contextPresent: boolean;
  uiFlagBefore: number;
  uiFlagAfter: number;
  vectorBefore: number[];
  vectorAfter: number[];
  stubEvents: { name: string; rva: string; requestedViewFlag?: number }[];
  returnPC: string;
}

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-modifiers-inputs/toggle-oracle/toggle-oracle.json', import.meta.url), 'utf8')) as {
  status: string;
  execution: { caseCount: number; returnSentinel: string; executedOriginalFunctions: string[] };
  cases: NativeCase[];
};

test('modifier row port matches the captured native membership, mutation, sorting and pose requests', () => {
  assert.equal(oracle.status, 'passed-bounded-native-toggle-path');
  assert.equal(oracle.execution.caseCount, 16);
  assert.equal(oracle.cases.length, 16);
  assert.equal(new Set(oracle.cases.map(row => row.case)).size, 16);
  assert.deepEqual(new Set(oracle.execution.executedOriginalFunctions), new Set(['0xb2ca20', '0x10d27d8', '0x10d2a00', '0x10d2a58']));
  for (const row of oracle.cases) {
    assert.equal(row.returnPC, oracle.execution.returnSentinel);
    const before = [...row.vectorBefore];
    const result = nativeModifierToggle({ index: row.index, uiByte: row.uiFlagBefore,
      contextPresent: row.contextPresent, selection: before });
    assert.deepEqual(result.selection, row.vectorAfter, row.case);
    assert.equal(result.uiByte, row.uiFlagAfter, row.case);
    const poses = row.stubEvents.filter(event => event.name === 'setToggleView');
    assert.ok(poses.length <= 1, row.case);
    assert.equal(result.frame, poses[0]?.requestedViewFlag ?? null, row.case);
    assert.equal(result.refreshEditor, row.stubEvents.some(event => event.name === 'refreshPose'), row.case);
    const callback = row.stubEvents.find(event => event.name.startsWith('specialMinus'));
    assert.equal(result.callback, callback?.rva ?? null, row.case);
    assert.deepEqual(before, row.vectorBefore, `${row.case}: input mutated`);
  }
});
