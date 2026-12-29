import assert from 'node:assert/strict';
import test from 'node:test';
import { FramePerformance, type FrameStats } from '../../../src/platform/performance/frame-performance.ts';

function sample(monitor: FramePerformance, gap: number, adjust = true): FrameStats {
  for (let i = 0; i < 1000; i++) {
    const stats = monitor.record(gap, adjust);
    if (stats) return stats;
  }
  throw new Error('Expected a complete timing window');
}

test('isolated frame stalls are reported without changing resolution', () => {
  const monitor = new FramePerformance();
  for (let i = 0; i < 3; i++) {
    assert.equal(monitor.record(120), null);
    const stats = sample(monitor, 1000 / 60);
    assert.equal(stats.maxMs, 120);
    assert.equal(stats.stalls, 1);
    assert.equal(stats.scale, 1);
  }
});

test('sustained slow frames gradually reduce resolution to a floor', () => {
  const monitor = new FramePerformance();
  assert.equal(sample(monitor, 32).scale, 1);
  assert.equal(sample(monitor, 32).scale, 0.9);
  for (let i = 0; i < 20; i++) sample(monitor, 40);
  assert.equal(monitor.scale, 0.7);
});

test('recovery is slower than degradation to avoid quality oscillation', () => {
  const monitor = new FramePerformance();
  sample(monitor, 32); sample(monitor, 32);
  for (let i = 0; i < 5; i++) assert.equal(sample(monitor, 1000 / 60).scale, 0.9);
  assert.equal(sample(monitor, 1000 / 60).scale, 1);
});

test('inactive intervals and scene resets do not count toward degradation', () => {
  const monitor = new FramePerformance();
  sample(monitor, 32);
  monitor.resetWindow();
  assert.equal(sample(monitor, 32).scale, 1);
  for (let i = 0; i < 5; i++) assert.equal(sample(monitor, 40, false).scale, 1);
  assert.equal(sample(monitor, 32).scale, 1);
  assert.equal(sample(monitor, 32).scale, 0.9);
  assert.equal(monitor.record(NaN), null);
});
