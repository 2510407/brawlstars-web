import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { trophyMarkerFrame } from '../../../src/ui/progression/trophy-marker-frame';

type NativeCase = {
  id: string;
  peak: number;
  start: number;
  end: number;
  frameCount: number;
  maxPresent: boolean;
  indicatorPresent: boolean;
  initialFrame: number;
  selectedFrame: number | null;
  setterRequests: number[];
  projection: null | { frameAtProjection: number; indicatorXY: number[] };
  restoredFrame: number;
  returnS0S1: number[];
};
const FIXTURES = JSON.parse(readFileSync(new URL('../../../../research/native/trophy-world-marker/frame-oracle/native-fixtures.json', import.meta.url), 'utf8')) as {
  elfSha256: string;
  projectionFixtureXY: number[];
  cases: NativeCase[];
};

test('native oracle fixture set captures interval boundaries, f32 rounding, and int16 frame-count limit', () => {
  assert.equal(FIXTURES.elfSha256, 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74');
  assert.deepEqual(FIXTURES.cases.map(({ id }) => id), [
    'band20_30_peak0', 'band20_30_peak15', 'band20_30_peak20', 'band20_30_peak25', 'band20_30_peak30', 'band20_30_peak31',
    'band65_75_peak64', 'band65_75_peak65', 'band65_75_peak70', 'band65_75_peak75', 'band65_75_peak76',
    'band100_105_peak99', 'band100_105_peak100', 'band100_105_peak102', 'band100_105_peak105', 'band100_105_peak106',
    'f32_boundary_3_of_11', 'equal_at', 'equal_above', 'single_frame', 'two_frames', 'int16_max_frame_count',
    'missing_max', 'missing_indicator',
  ]);
  for (const fixture of FIXTURES.cases) {
    if (fixture.selectedFrame !== null) {
      assert.equal(trophyMarkerFrame(fixture.peak, fixture.start, fixture.end, fixture.frameCount), fixture.selectedFrame, fixture.id);
      assert.deepEqual(fixture.setterRequests, [fixture.selectedFrame, fixture.initialFrame], fixture.id);
      assert.equal(fixture.projection?.frameAtProjection, fixture.selectedFrame, fixture.id);
      assert.equal(fixture.restoredFrame, fixture.initialFrame, fixture.id);
      assert.deepEqual(fixture.returnS0S1, FIXTURES.projectionFixtureXY, fixture.id);
    } else {
      assert.equal(fixture.maxPresent && fixture.indicatorPresent, false, fixture.id);
      assert.deepEqual(fixture.setterRequests, [], fixture.id);
      assert.equal(fixture.projection, null, fixture.id);
      assert.deepEqual(fixture.returnS0S1, [0, 0], fixture.id);
      assert.equal(fixture.restoredFrame, fixture.initialFrame, fixture.id);
    }
  }
  assert.equal(trophyMarkerFrame(3, 0, 11, 100), 27, 'binary32 division/product crosses the integer boundary');
  assert.equal(Math.trunc((3 / 11) * 99), 26, 'double arithmetic would produce the wrong native frame');
});

test('invalid dataset integers, reversed intervals, and frame counts throw RangeError', () => {
  for (const args of [
    [-1, 0, 1, 100], [1.5, 0, 2, 100], [0, -1, 1, 100], [0, 0, 1.25, 100],
    [0, 2, 1, 100], [0, 0, 1, 0], [0, 0, 1, 32768], [0, 0, 1, 1.5],
    [0, 0, Number.MAX_SAFE_INTEGER + 1, 10],
  ] as const) {
    assert.throws(() => trophyMarkerFrame(args[0],args[1],args[2],args[3]), RangeError);
  }
});
