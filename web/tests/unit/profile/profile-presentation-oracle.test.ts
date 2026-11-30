import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { presentationCamera } from '../../../src/render/actors/presentation';

const bytes = readFileSync(new URL('../../../../research/native/android-target-observation/root-profile-actor-oracle-20261129/profile-actor-unknown-parent-partial-20261129.json', import.meta.url));
const sample = JSON.parse(bytes.toString('utf-8'));
const actor = sample.primarySceneCharacter;

test('Profile camera projection and view match the bounded native primary sample', () => {
  assert.equal(sample.installedApkSha256, '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88');
  assert.equal(sample.mappedLibrarySha256, 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74');
  assert.equal(actor.vtableRva, '0x13ca5e0');
  assert.deepEqual(actor.cameraRect, [-110, -180, 110, 180]);
  const width = actor.cameraRect[2] - actor.cameraRect[0];
  const height = actor.cameraRect[3] - actor.cameraRect[1];
  const camera = presentationCamera({ x: width / 2, y: height / 2, width, height, context: 'profile' }, width, height);
  for (const [name, actual, expected] of [
    ['projection', camera.projectionMatrix.elements, actor.projectionMatrix],
    ['view', camera.matrixWorldInverse.elements, actor.viewMatrix],
  ] as const) {
    assert.equal(expected.length, 16);
    for (let i = 0; i < 16; i++) assert.ok(Math.abs(actual[i] - expected[i]) < 1e-6,
      `${name}[${i}] differs from the observed native float32 value`);
  }
  assert.deepEqual(actor.affineValues, [1, 0, 0, 1, 0, 0]);
  assert.equal(sample.resolutionStatus, 'profileActorAncestorUnresolved');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'e40cc4261401ae80e1fc91a5304660d87069e83bfd0db4a2a586f0b945d0cc0d');
});
