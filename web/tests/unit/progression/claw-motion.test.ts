import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clawExpression, initialClawMotion, stepClawMotion } from '../../../src/ui/progression/native-claw-motion';

const fixture = JSON.parse(readFileSync(new URL('../../../../research/native/buffies-claw/motion-fixtures.json', import.meta.url), 'utf8'));

test('Claw float32 motion agrees with 1050 original ARM64 slice executions', () => {
  assert.equal(fixture.status, 'passed'); assert.equal(fixture.cases.length, 1050);
  for (const [index, c] of fixture.cases.entries()) {
    const actual = stepClawMotion(c.before, c.input, c.elapsed);
    assert.deepEqual(actual, c.after, `native case ${index}`);
  }
});

test('Capsule expression selection matches original rand-driven arithmetic and prevents immediate repetition', () => {
  for (const c of fixture.faceCases) assert.deepEqual(clawExpression(c.seed, c.draw), c.after);
});

test('Invalid claw snapshots are rejected without mutating the previous state', () => {
  const before = initialClawMotion(), saved = { ...before }, input = { active: false, presses: 0, phase: 2, forceX: 0 };
  assert.throws(() => stepClawMotion({ ...before, targetX: NaN }, input, 0.016));
  assert.throws(() => stepClawMotion(before, { ...input, presses: -1 }, 0.016));
  assert.throws(() => stepClawMotion(before, input, -1));
  assert.deepEqual(before, saved);
});
