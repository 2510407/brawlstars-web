import test from 'node:test';
import assert from 'node:assert/strict';
import { projectileClipTransform, projectileFrameByElevation, projectileVisualScale } from '../../../src/render/combat/projectile-visual';

test('source rendering modes distinguish fixed rotation, directional frames and vertical mirroring boundaries', () => {
  assert.equal(projectileClipTransform('DoNotRotateClip', 160, 16).rotation, 0);
  assert.equal(projectileClipTransform('UseZFrames', 90, 16).rotation, Math.PI / 2);
  assert.deepEqual(projectileClipTransform('Use360Frames', -90, 16), { rotation: 0, verticalSign: 1, directionalFrame: 12 });
  for (const [angle, sign] of [[90, 1], [91, -1], [180, -1], [269, -1], [270, 1]]) assert.equal(projectileClipTransform('UseVerticalMirroring', angle, 1).verticalSign, sign);
});

test('source visual size uses integer promille interpolation with zero endpoints defaulting to 100 percent', () => {
  assert.equal(projectileVisualScale({}, { Scale: '120' }, 0.5), 1.2);
  assert.equal(projectileVisualScale({ ScaleStart: '50', ScaleEnd: '200' }, { Scale: '120' }, 0), 0.6);
  assert.equal(projectileVisualScale({ ScaleStart: '50', ScaleEnd: '200' }, { Scale: '120' }, 1), 2.4);
  assert.equal(projectileVisualScale({ ScaleStart: '50', ScaleEnd: '200' }, { Scale: '120' }, 0.333), 1.188);
  assert.equal(projectileVisualScale({ ScaleStart: '0', ScaleEnd: '0' }, { Scale: '100' }, 0.5), 1);
});

test('Z frames follow ascending, level and descending motion rather than elapsed animation time', () => {
  const rising = projectileFrameByElevation(1, 1, 100), level = projectileFrameByElevation(1, 0, 100), falling = projectileFrameByElevation(1, -1, 100);
  assert.equal(rising, 25); assert.equal(level, 50); assert.equal(falling, 75);
  assert.equal(projectileFrameByElevation(0, -100, 1), 0);
});
