import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { passHeaderSide, passRootPosition } from '../../../src/ui/progression/pass-screen-layout';

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/pass-shell-inputs/layout/anchor-fixtures.json', import.meta.url), 'utf8')) as {
  status: string; caseCount: number; cases: {side: 'root' | 'left' | 'right'; width: number; height: number; authored: [number, number]; mode: 1 | 2 | 5; result: [number, number]}[];
};
test('Pass side anchors and root placement match original ARM64 fixtures', () => {
  assert.equal(oracle.status, 'passed'); assert.equal(oracle.caseCount, 21);
  for (const item of oracle.cases) {
    const result = item.side === 'root' ? passRootPosition(item.width, item.height, item.mode)
      : passHeaderSide(item.width, ...item.authored, item.side);
    assert.deepEqual(result, item.side === 'root' ? item.result.map(Math.floor) : item.result);
  }
});
