import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, nearestPoint, randomGenerator } from '../../../src/game/core/math';

test('nearest targeting preserves stable ordering, filtering, and the original collection', () => {
  const origin = { x: 0, y: 0 };
  const points = [{ x: 1, y: 0, alive: false }, { x: -2, y: 0, alive: true }, { x: 2, y: 0, alive: true }];
  const snapshot = structuredClone(points);
  assert.equal(nearestPoint(origin, points), points[0]);
  assert.equal(nearestPoint(origin, points, point => point.alive), points[1]);
  assert.equal(nearestPoint(origin, points, () => false), undefined);
  assert.equal(nearestPoint(origin, []), undefined);
  assert.deepEqual(points, snapshot);
});

test('single-pass targeting matches the stable distance sort across deterministic arena samples', () => {
  const random = randomGenerator(731);
  for (let sample = 0; sample < 500; sample++) {
    const origin = { x: random() * 100, y: random() * 100 };
    const points = Array.from({ length: sample % 31 }, (_, id) => ({ x: random() * 100, y: random() * 100, id }));
    const accepts = (point: typeof points[number]) => point.id % 3 !== 0;
    const expected = points.filter(accepts).sort((a, b) => distance(origin, a) - distance(origin, b))[0];
    assert.equal(nearestPoint(origin, points, accepts), expected);
  }
});
