import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {healthFrame} from '../../../src/ui/combat/native-fighter-labels';

const evidence = JSON.parse(readFileSync(new URL('../../../../research/native/summon-presentation/native-fixtures.json', import.meta.url), 'utf8'));

test('health-frame conversion matches twenty executions of the original ARM64 instruction block', () => {
  assert.equal(evidence.originalCodePatched, false);
  assert.equal(evidence.healthArithmetic.length, 20);
  for (const sample of evidence.healthArithmetic) assert.equal(healthFrame(sample.hp, sample.maximum, sample.count), sample.frame);
});
