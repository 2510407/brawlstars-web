import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePlayerFacing } from '../../../src/game/core/player-facing.ts';
import { projectedSpriteRotation } from '../../../src/render/core/screen-heading.ts';
import { copyCanvasRGBA } from '../../../src/render/core/readback-rgba.ts';

test('movement alone faces actual displacement in all four directions', () => {
  assert.equal(resolvePlayerFacing(1.3, { x: 1, y: 0 }, null), 0);
  assert.equal(resolvePlayerFacing(1.3, { x: 0, y: -1 }, null), -Math.PI / 2);
  assert.equal(resolvePlayerFacing(1.3, { x: -1, y: 0 }, null), Math.PI);
  assert.equal(resolvePlayerFacing(1.3, { x: 0, y: 1 }, null), Math.PI / 2);
  assert.equal(resolvePlayerFacing(1.3, { x: 0, y: 0 }, null), 1.3);
});
test('manual aim owns heading while moving, and the attack animation keeps its shot direction', () => {
  assert.equal(resolvePlayerFacing(0, { x: 1, y: 0 }, { x: 0, y: -2 }), -Math.PI / 2);
  assert.equal(resolvePlayerFacing(0, { x: 1, y: 0 }, { x: 0, y: -2 }, Math.PI), Math.PI);
  assert.equal(resolvePlayerFacing(Math.PI, { x: 0, y: 1 }, null), Math.PI / 2);
});
test('same physical diagonal keeps the same sprite angle on square, widescreen and portrait displays', () => {
  for (const aspect of [1, 16 / 9, 2110 / 836, 9 / 16]) {
    assert.ok(Math.abs(projectedSpriteRotation(0.1 / aspect, 0.1, aspect) + Math.PI / 4) < 1e-12);
    assert.ok(Math.abs(projectedSpriteRotation(-0.1 / aspect, 0.1, aspect) - Math.PI / 4) < 1e-12);
    assert.equal(projectedSpriteRotation(0, 0.1, aspect), 0);
    assert.equal(projectedSpriteRotation(0, 0, aspect), 0);
  }
});
test('offscreen readback flips rows and restores straight alpha without changing opaque colors', () => {
  const src = new Uint8Array([10,20,30,255, 40,50,60,255, 64,32,16,128, 0,0,0,0]);
  const dst = new Uint8ClampedArray(16);
  copyCanvasRGBA(src, dst, 2, 2);
  assert.deepEqual([...dst], [128,64,32,128, 0,0,0,0, 10,20,30,255, 40,50,60,255]);
  assert.throws(() => copyCanvasRGBA(src, new Uint8ClampedArray(0), 2, 2), /size/);
});
