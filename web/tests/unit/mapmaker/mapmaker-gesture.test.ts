import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MapMakerGesture, nativeEditorHoldWindow, nativeEditorPanThreshold } from '../../../src/platform/mapmaker/mapmaker-gesture';

test('pan threshold follows the original movement handler across stage scales and float32 boundaries', () => {
  const fixture = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-native-placement/input-controller/pan-oracle/native-results.json', import.meta.url), 'utf8'));
  assert.equal(fixture.status, 'passed'); assert.equal(fixture.cases.length, 32);
  for (const row of fixture.cases) {
    assert.ok(row.returned && row.instructions > 0);
    const input = row.input;
    if (input.mode !== 0 || input.blocked) continue;
    assert.equal(nativeEditorPanThreshold({ x: input.origin[0], y: input.origin[1] }, { x: input.current[0], y: input.current[1] }, input.scale), row.mode === 1);
  }
});

test('browser gesture binding keeps tap, pan and admitted trace modes separate', () => {
  const gesture = new MapMakerGesture();
  gesture.begin({ x: 0, y: 0 }, { x: 0, y: 0 }, 1);
  assert.deepEqual(gesture.move({ x: 8, y: 8 }, { x: 0, y: 0 }), { kind: 'none' }, 'threshold is per axis, not Euclidean distance');
  assert.deepEqual(gesture.end(), { kind: 'tap', point: { x: 8, y: 8 } });
  gesture.begin({ x: 0, y: 0 }, { x: 0, y: 0 }, 1);
  gesture.move({ x: 8, y: 0 }, { x: 0, y: 0 });
  assert.deepEqual(gesture.move({ x: 11, y: 0 }, { x: 0, y: 0 }), { kind: 'pan', dx: 11, dy: 0 });
  assert.deepEqual(gesture.hold(0.3, true, true), { kind: 'none' });
  assert.deepEqual(gesture.move({ x: 12, y: 0 }, { x: 0, y: 0 }), { kind: 'pan', dx: 1, dy: 0 });
  assert.deepEqual(gesture.end(), { kind: 'none' });
  gesture.begin({ x: 5, y: 5 }, { x: 2, y: 2 }, 1);
  assert.deepEqual(gesture.hold(0.3, true, true), { kind: 'trace', point: { x: 5, y: 5 } });
  assert.deepEqual(gesture.move({ x: 100, y: 100 }, { x: 5, y: 5 }), { kind: 'trace', point: { x: 100, y: 100 } });
  assert.deepEqual(gesture.end(), { kind: 'none' });
});

test('hold eligibility retains native time, Open-cell and sticky cell-change guards', () => {
  assert.equal(nativeEditorHoldWindow(0.2), false); assert.equal(nativeEditorHoldWindow(0.200001), true);
  assert.equal(nativeEditorHoldWindow(2), true); assert.equal(nativeEditorHoldWindow(2.000001), false);
  const gesture = new MapMakerGesture();
  for (const [allowed, open] of [[false, true], [true, false]]) {
    gesture.begin({ x: 0, y: 0 }, { x: 0, y: 0 }, 1); assert.deepEqual(gesture.hold(0.3, allowed, open), { kind: 'none' }); gesture.end(true);
  }
  gesture.begin({ x: 0, y: 0 }, { x: 0, y: 0 }, 1);
  gesture.move({ x: 1, y: 0 }, { x: 1, y: 0 }); gesture.move({ x: 0, y: 0 }, { x: 0, y: 0 });
  assert.deepEqual(gesture.hold(0.3, true, true), { kind: 'none' }, 'returning to the initial cell does not clear the native sticky flag');
  assert.deepEqual(gesture.end(true), { kind: 'none' }, 'cancelled pointer does not paint');
});

test('mode two previews an object without painting or panning and releases only on pointerup', () => {
  const gesture = new MapMakerGesture();
  gesture.begin({ x: 20, y: 20 }, { x: 1, y: 1 }, 1);
  assert.deepEqual(gesture.holdObject(0.2, true), { kind: 'none' });
  assert.deepEqual(gesture.holdObject(0.3, false), { kind: 'none' });
  assert.deepEqual(gesture.holdObject(0.3, true), { kind: 'object', point: { x: 20, y: 20 } });
  assert.equal(gesture.mode, 2);
  assert.deepEqual(gesture.move({ x: 200, y: 100 }, { x: 7, y: 3 }), { kind: 'object', point: { x: 200, y: 100 } });
  assert.deepEqual(gesture.end(), { kind: 'drop', point: { x: 200, y: 100 } });
  gesture.begin({ x: 20, y: 20 }, { x: 1, y: 1 }, 1); gesture.holdObject(0.3, true);
  assert.deepEqual(gesture.end(true), { kind: 'none' });
});
