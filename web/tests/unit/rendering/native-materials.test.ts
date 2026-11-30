import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CustomBlending, DataTexture, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector4 } from 'three';
import { NativeActorMaterial, lightmapUV, type NativeMaterialRecipe } from '../../../src/render/materials/native-materials';

const recipe = (blend = 4): NativeMaterialRecipe => ({ index: 0, name: 'source', source: { shader: 'uber', constants: ['DIFFUSE', 'LIGHTMAP', 'SPECULAR'], blendMode: blend }, textures: {}, menuTextures: {} });

test('all actor and scenery texture identities resolve without package-name collisions', () => {
  const paths = new Map<string, string>();
  for (const name of ['manifest', 'environment']) {
    const manifest = JSON.parse(readFileSync(new URL(`../public/assets/materials/${name}.json`, new URL("../../", import.meta.url)), 'utf8'));
    for (const [source, item] of Object.entries(manifest.textures) as [string, { path: string; sha256: string }][]) {
      const bytes = readFileSync(new URL(`../public${item.path}`, new URL("../../", import.meta.url)));
      const actual = createHash('sha256').update(bytes).digest('hex');
      assert.equal(actual, item.sha256, source);
      assert.ok(item.path.endsWith(actual.slice(0, 20) + '.mtx'), source);
      assert.ok(!paths.has(item.path) || paths.get(item.path) === item.sha256, source);
      paths.set(item.path, item.sha256);
    }
  }
});

test('source lightmaps address normalized camera-space normals with the authored vertical sign', () => {
  assert.deepEqual(lightmapUV([1, 0, 0]), [1, 0.5]);
  assert.deepEqual(lightmapUV([0, 2, 0]), [0.5, 0]);
  assert.deepEqual(lightmapUV([0, -1, 0]), [0.5, 1]);
  assert.throws(() => lightmapUV([0, 0, 0]), /Invalid/);
  assert.throws(() => lightmapUV([NaN, 0, 0]), /Invalid/);
});

test('native blend table preserves premultiplied, additive and straight-alpha factors', () => {
  const normal = new NativeActorMaterial(recipe(0), {}), additive = new NativeActorMaterial(recipe(1), {}), straight = new NativeActorMaterial(recipe(5), {});
  assert.equal(normal.blending, CustomBlending); assert.equal(normal.blendSrc, OneFactor); assert.equal(normal.blendDst, OneMinusSrcAlphaFactor);
  assert.equal(additive.blendSrc, OneFactor); assert.equal(additive.blendDst, OneFactor);
  assert.equal(straight.blendSrc, SrcAlphaFactor); assert.equal(straight.blendDstAlpha, OneMinusSrcAlphaFactor);
  assert.throws(() => new NativeActorMaterial(recipe(12), {}), /blend mode is unresolved/);
  [normal, additive, straight].forEach(m => m.dispose());
});

test('actor material clones share immutable textures and keep independent face and vector uniforms', () => {
  const texture = new DataTexture(new Uint8Array([128, 64, 32, 255]), 1, 1);
  const original = new NativeActorMaterial(recipe(), { diffuseTex: texture }), first = original.clone(), second = original.clone();
  const face = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  first.setFace(face, new Vector4(2, 2, 0, -1));
  assert.equal(first.uniforms.nativeDiffuse.value, texture); assert.equal(second.uniforms.nativeDiffuse.value, texture);
  assert.equal(first.uniforms.nativeHasFace.value, true); assert.equal(second.uniforms.nativeHasFace.value, false);
  assert.notEqual(first.uniforms.nativeFaceUV.value, second.uniforms.nativeFaceUV.value);
  first.setFace(null); assert.equal(first.uniforms.nativeHasFace.value, false);
  [original, first, second].forEach(m => m.dispose()); texture.dispose(); face.dispose();
});

test('bound diffuse slots and standalone lightmap specular follow native legacy-material conversion', () => {
  const texture = new DataTexture(new Uint8Array([128, 64, 32, 255]), 1, 1), source = recipe();
  source.source.constants = ['EMISSION'];
  const material = new NativeActorMaterial(source, { diffuseTex: texture, lightmapSpecular: texture });
  assert.equal(material.uniforms.nativeHasDiffuse.value, true);
  assert.equal(material.uniforms.nativeHasLightSpecular.value, true);
  assert.equal(material.uniforms.nativeHasSpecular.value, false);
  assert.deepEqual(material.uniforms.nativeSpecularColor.value, [1, 1, 1]);
  material.dispose(); texture.dispose();
});

test('screen-space opacity texture binds source animation flags and channel contract', () => {
  const source = recipe(0), texture = new DataTexture(new Uint8Array([64, 128, 192, 255]), 1, 1);
  source.source.variables = { booleans: { enableOpacityScreenSpace: true, enableOpacityAnimation: true } };
  const material = new NativeActorMaterial(source, { opacityTex: texture });
  assert.equal(material.uniforms.nativeHasOpacityTexture.value, true);
  assert.equal(material.uniforms.nativeOpacityScreenSpace.value, true);
  assert.equal(material.uniforms.nativeOpacityAnimation.value, true);
  assert.match(material.fragmentShader, /clamp\(\(opacitySample\.x \+ opacitySample\.y\) \* opacitySample\.z, 0\.0, 1\.0\)/);
  assert.match(material.fragmentShader, /opacityUv -= vec2\(nativeTime \* 0\.25\)/);
  material.dispose(); texture.dispose();
});

test('Hologram shader uses the stencil sample, colorize multiplier and additive emission', () => {
  const source = recipe(1), stencil = new DataTexture(new Uint8Array([40, 80, 120, 200]), 1, 1);
  source.source.shader = 'hologram'; source.source.constants = ['STENCIL'];
  const material = new NativeActorMaterial(source, { stencilTex: stencil });
  assert.equal(material.uniforms.nativeHologram.value, true);
  assert.equal(material.uniforms.nativeHasFace.value, true);
  assert.match(material.fragmentShader, /hologram \*= nativeColorize;/);
  assert.match(material.fragmentShader, /hologram\.rgb \+= nativeEmissionColor;/);
  material.dispose(); stencil.dispose();
});

test('declared source clip planes require a complete finite vector before actor publication', () => {
  const source = recipe(); source.source.constants.push('CLIP_PLANE');
  assert.throws(() => new NativeActorMaterial(source, {}), /clip plane is unresolved/);
  for (const clipPlane of [[0, 0, 1], [0, 0, NaN, 0]]) {
    source.source.variables = { floatVectors: { clipPlane } };
    assert.throws(() => new NativeActorMaterial(source, {}), /clip plane is unresolved/);
  }
  source.source.variables = { floatVectors: { clipPlane: [0, 0, 1, 0] } };
  const material = new NativeActorMaterial(source, {}), copy = material.clone();
  assert.equal(material.uniforms.nativeHasClipPlane.value, true);
  assert.deepEqual(material.uniforms.nativeClipPlane.value.toArray(), [0, 0, 1, 0]);
  copy.uniforms.nativeClipPlane.value.w = 2;
  assert.equal(material.uniforms.nativeClipPlane.value.w, 0);
  material.dispose(); copy.dispose();
});
