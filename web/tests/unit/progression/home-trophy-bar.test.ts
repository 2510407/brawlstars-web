import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { selectHomeTrophyBarFrame } from '../../../src/ui/lobby/home-trophy-bar';

interface OracleCase {
  case: string;
  frameCount: number;
  lower: number;
  upper: number;
  total: number;
  reverse: 0 | 1;
  frameSetterArgument: number;
}

const oracle = JSON.parse(readFileSync(
  new URL('../../../../research/native/ranked-lobby-audit/trophy-bar-oracle/replay.json', import.meta.url),
  'utf8',
)) as { frameResults: { cases: OracleCase[] } };

test('pure home bar frame selector matches every captured E5F2DC replay fixture', () => {
  assert.equal(oracle.frameResults.cases.length, 149);
  for (const row of oracle.frameResults.cases) {
    assert.deepEqual(selectHomeTrophyBarFrame({
      value: row.total,
      lower: row.lower,
      upper: row.upper,
      frameCount: row.frameCount,
      reverse: row.reverse === 1,
    }), { requestedFrame: row.frameSetterArgument }, row.case);
  }
});

test('FMADD half-frame boundary fixtures come from the captured replay', () => {
  const boundaryRows = oracle.frameResults.cases.filter(row => row.case.startsWith('fmadd-boundary-'));
  assert.equal(boundaryRows.length, 56);
  for (const row of boundaryRows) {
    assert.equal(selectHomeTrophyBarFrame({
      value: row.total,
      lower: row.lower,
      upper: row.upper,
      frameCount: row.frameCount,
      reverse: row.reverse === 1,
    }).requestedFrame, row.frameSetterArgument, row.case);
  }
});

test('frame count one preserves the measured out-of-range setter argument', () => {
  const normal = oracle.frameResults.cases.find(row => row.case === 'frames-1-below_previous-reverse-0');
  const reverse = oracle.frameResults.cases.find(row => row.case === 'frames-1-below_previous-reverse-1');
  assert.ok(normal && reverse);
  assert.equal(selectHomeTrophyBarFrame({
    value: normal.total, lower: normal.lower, upper: normal.upper,
    frameCount: normal.frameCount, reverse: false,
  }).requestedFrame, -1);
  assert.equal(selectHomeTrophyBarFrame({
    value: reverse.total, lower: reverse.lower, upper: reverse.upper,
    frameCount: reverse.frameCount, reverse: true,
  }).requestedFrame, 1);
});

test('inputs stay within the native signed and frame-count widths', () => {
  assert.throws(() => selectHomeTrophyBarFrame({
    value: 0x80000000, lower: 0, upper: 1, frameCount: 100, reverse: false,
  }), /signed int32/);
  assert.throws(() => selectHomeTrophyBarFrame({
    value: 0, lower: 0, upper: 1, frameCount: 0, reverse: false,
  }), /positive signed 16-bit/);
  assert.throws(() => selectHomeTrophyBarFrame({
    value: 0, lower: 0, upper: 1, frameCount: 100, reverse: 1 as unknown as boolean,
  }), /reverse must be a boolean/);
});
