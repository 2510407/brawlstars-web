import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { observedTrainingHudMatrix, TRAINING_HUD_OBSERVATION as source } from '../../../src/ui/combat/training-hud-observation';

test('the Training layout profile reproduces verified native scalars only in its observed domain', () => {
  const bytes = readFileSync(new URL('../../' + source.evidence, new URL("../../", import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), source.evidenceSha256);
  const evidence = JSON.parse(bytes.toString('utf8'));
  assert.equal(evidence.installedApkSha256, source.apkSha256);
  assert.deepEqual(observedTrainingHudMatrix(1024, 576, source.sourceSha256), evidence.raidToStageMatrices[0].matrix);
  assert.equal(observedTrainingHudMatrix(1229, 576, source.sourceSha256), null);
  assert.throws(() => observedTrainingHudMatrix(1024, 576, 'different-ui-source'), /another UI source/);
});
