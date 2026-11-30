import assert from 'node:assert/strict';
import test from 'node:test';
import { DoubleSide, MeshStandardMaterial, Texture } from 'three';
import { sourceToonMaterial } from '../../../src/render/actors/models';

test('source blend, mask and opaque materials retain their alpha mode instead of discarding faint source gradients', () => {
  const texture = new Texture();
  for (const [transparent, alphaTest] of [[true, 0], [false, 0.5], [false, 0]] as const) {
    const source = new MeshStandardMaterial({ name: 'source-light-gradient', color: 0xffe855, map: texture, transparent, alphaTest, opacity: 0.8, side: DoubleSide, depthWrite: !transparent });
    const result = sourceToonMaterial(source);
    assert.equal(result.alphaTest, alphaTest); assert.equal(result.transparent, transparent); assert.equal(result.opacity, 0.8);
    assert.equal(result.name, source.name); assert.equal(result.map, texture); assert.equal(result.color.getHex(), source.color.getHex());
    assert.equal(result.depthWrite, source.depthWrite); assert.equal(result.side, source.side);
    if (transparent) assert.ok(73 / 255 > result.alphaTest, 'The original faint arena gradient must survive the alpha cutoff');
    result.dispose(); source.dispose();
  }
  texture.dispose();
});
