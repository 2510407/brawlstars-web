import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { stepTrophyQuickTween } from '../../../src/ui/progression/trophy-quick-tween';

interface NativeFixture {
  status: string;
  nativeCodePatched: boolean;
  androidExecution: string;
  routine: {
    startXYZOffsets: number[];
    targetXYZOffsets: number[];
    durationOffset: number;
    elapsedOffset: number;
    activeByteOffset: number;
    setterVtableOffset: number;
  };
  fixtureCaseCount: number;
  cases: Array<{
    name: string;
    start: [number, number, number];
    target: [number, number, number];
    duration: number;
    initialElapsed: number;
    steps: Array<{
      delta: number;
      position: [number, number, number];
      elapsed: number;
      active: boolean;
    }>;
  }>;
}

const fixture = JSON.parse(readFileSync(
  new URL('../../../../research/native/trophy-world-next-audit/tween-oracle/native-results.json', import.meta.url),
  'utf8',
)) as NativeFixture;

function withinNativeFmaTolerance(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= 3e-6 * Math.max(1, Math.abs(expected));
}

test('fixture records the native routine layout and source limitations', () => {
  assert.equal(fixture.status, 'passed');
  assert.equal(fixture.nativeCodePatched, false);
  assert.equal(fixture.androidExecution, 'unrun');
  assert.deepEqual(fixture.routine.startXYZOffsets, [32, 36, 48]);
  assert.deepEqual(fixture.routine.targetXYZOffsets, [40, 44, 52]);
  assert.equal(fixture.routine.durationOffset, 56);
  assert.equal(fixture.routine.elapsedOffset, 60);
  assert.equal(fixture.routine.activeByteOffset, 397);
  assert.equal(fixture.routine.setterVtableOffset, 296);
  assert.equal(fixture.fixtureCaseCount, fixture.cases.length);
});

test('step matches all captured native frame results, allowing float32 FMA rounding', () => {
  for (const item of fixture.cases) {
    let elapsed = item.initialElapsed;
    for (const [index, expected] of item.steps.entries()) {
      const actual = stepTrophyQuickTween({
        start: item.start,
        target: item.target,
        duration: item.duration,
        elapsed,
      }, expected.delta);
      assert.equal(actual.elapsed, expected.elapsed, `${item.name} frame ${index}: elapsed`);
      assert.equal(actual.active, expected.active, `${item.name} frame ${index}: active`);
      for (let axis = 0; axis < 3; axis += 1) {
        assert.ok(withinNativeFmaTolerance(actual.position[axis]!, expected.position[axis]!),
          `${item.name} frame ${index} axis ${axis}: ${actual.position[axis]} vs ${expected.position[axis]}`);
      }
      elapsed = actual.elapsed;
    }
  }
});

test('rejects non-finite inputs, malformed vectors and negative duration', () => {
  const valid = { start: [0, 0, 0] as [number, number, number], target: [1, 1, 1] as [number, number, number], duration: 1, elapsed: 0 };
  assert.throws(() => stepTrophyQuickTween(null as never, 0));
  assert.throws(() => stepTrophyQuickTween({ ...valid, start: [0, Number.NaN, 0] }, 0));
  assert.throws(() => stepTrophyQuickTween({ ...valid, target: [0, 0] as never }, 0));
  assert.throws(() => stepTrophyQuickTween({ ...valid, duration: -1 }, 0));
  assert.throws(() => stepTrophyQuickTween(valid, Number.POSITIVE_INFINITY));
  assert.throws(() => stepTrophyQuickTween({ ...valid, elapsed: Number.MAX_VALUE }, 0));
});
