import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { advanceStarrDropFrame } from '../../../src/render/actors/starr-drop';

const manifest = JSON.parse(readFileSync(new URL('../../../public/assets/starr-drop/manifest.json', import.meta.url), 'utf8'));

test('container clocks preserve the observed end boundary, single wrap and stopped-frame behavior', () => {
  const range = { start: 15, end: 45 };
  assert.equal(advanceStarrDropFrame(range, 15, 1, 30, true), 15);
  assert.equal(advanceStarrDropFrame(range, 44, 0.1, 30, true), 17);
  assert.equal(advanceStarrDropFrame(range, 44, 0.1, 30, false), 45);
  assert.equal(advanceStarrDropFrame(range, 45, 1, 30, true), 45);
  assert.equal(advanceStarrDropFrame(range, 15, 3, 30, true), 75, 'B0E9BC wraps once; do not invent a modulo or actor seam');
  assert.equal(advanceStarrDropFrame(range, 15, 1, 0, false), 45);
  assert.equal(advanceStarrDropFrame(range, 15, 1, 0, true), 15);
  for (const delta of [-1, NaN, Infinity]) assert.throws(() => advanceStarrDropFrame(range, 15, delta, 30, false));
  assert.throws(() => advanceStarrDropFrame({ start: 4, end: 3 }, 4, 0, 30, false));
});

test('all packaged source phases stay inside the supplied 161-frame clip and retain independent expressions', () => {
  assert.equal(manifest.frameCount, 161);
  assert.equal(Object.keys(manifest.containers).length, 5);
  for (const container of Object.values(manifest.containers) as { phases: Record<string, { start: number; end: number }>; faces: Record<string, string> }[]) {
    for (const range of Object.values(container.phases)) assert.ok(range.start >= 0 && range.start <= range.end && range.end < manifest.frameCount);
    assert.equal(new Set(Object.values(container.faces)).size, 3);
  }
});
