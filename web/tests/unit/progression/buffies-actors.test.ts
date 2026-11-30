import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buffiesUnlockSettings } from '../../../src/render/actors/buffies-actors';
import { NativeActorMaterial } from '../../../src/render/materials/native-materials';
import { AnimationClip, DstAlphaFactor, OneFactor, OneMinusSrcColorFactor } from 'three';
import { nativeAnimationClip, type NativeAnimationBinding } from '../../../src/render/actors/native-animation';

const fixture = JSON.parse(readFileSync(new URL('../../../../research/native/buffies-actors/offset-fixtures.json', import.meta.url), 'utf8'));
test('all66 source preview/unlocking rows match the original ARM64 lookup,rotation,3-vector and scale helpers', () => {
  assert.equal(fixture.cases.length, 72);
  for (const item of fixture.cases) if (item.row) assert.deepEqual(buffiesUnlockSettings(item.row, item.context === 2 ? 'buy' : 'unlocking'), item.result);
});
test('partial,malformed and unsupported actor offset records reject instead of inventing a transform', () => {
  for (const patch of [{ BuyScreenScale: '' }, { BuyScreenRotation: 'NaN' }, { BuyScreenOffset: '0;0' }, { BuyScreenOffset: '0;0;Infinity' }]) assert.throws(() => buffiesUnlockSettings({ ...fixture.cases[0].row, ...patch }, 'buy'));
  assert.throws(() => buffiesUnlockSettings(fixture.cases[0].row, 'wrong' as never));
});
test('native material effects retain original recipe switches and independent instance matrices/times', () => {
  const recipe = { index: 0, name: 'source-effects', source: { shader: 'uber', blendMode: 4, constants: [], variables: {
    booleans: { hasNormalOutline: true, enableNormalOutline: true, enableGlow: true, enableGlowDirectional: true, enableGlowSpherical: true, enableSSColorize: true, enableSpecularAddDirectly: true },
    floats: { outlineWidth: 0.1, outlineIngameMul: 2, glowIntensity: 0.7, screenSpaceTextureScale: 10 }, floatVectors: { glowDir: [1, 2, 3], outlineColor: [0.2, 0.3, 0.4, 1] },
  } }, textures: {}, menuTextures: {} };
  const material = new NativeActorMaterial(recipe, {}), clone = material.clone();
  for (const key of ['nativeHasNormalOutline', 'nativeNormalOutline', 'nativeGlow', 'nativeGlowDirectional', 'nativeGlowSpherical', 'nativeScreenColorize', 'nativeSpecularAddDirectly']) assert.equal(material.uniforms[key].value, true);
  assert.equal(material.uniforms.nativeOutlineMultiplier.value, 2); assert.equal(material.uniforms.nativeGlowIntensity.value, 0.7);
  clone.uniforms.nativeInstanceMatrix.value.elements[12] = 99; clone.uniforms.nativeTime.value = 1;
  assert.equal(material.uniforms.nativeInstanceMatrix.value.elements[12], 0); assert.equal(material.uniforms.nativeTime.value, 0);
  material.dispose(); clone.dispose();
});
test('source blend modes2/3 use the captured destination-alpha/screen factors', () => {
  const make = (blendMode: number) => new NativeActorMaterial({ index: 0, name: 'source-blend', source: { shader: 'uber', blendMode, constants: [] }, textures: {}, menuTextures: {} }, {});
  const second = make(2), third = make(3);
  assert.equal(second.blendSrc, DstAlphaFactor); assert.equal(third.blendSrc, OneFactor); assert.equal(third.blendDst, OneMinusSrcColorFactor); assert.equal(third.blendDstAlpha, OneMinusSrcColorFactor);
  second.dispose(); third.dispose();
});
test('four source SoulCollector profile bindings explicitly retain the no-mapped-channel rest pose', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../../public/assets/buffies/animations.json', import.meta.url), 'utf8'));
  for (const index of [1787, 1788, 1789, 1790]) {
    const binding = manifest.actors[`buffies_${index}`].bindings.profile as NativeAnimationBinding;
    assert.equal(binding.restPose, true); assert.equal(binding.reference, 'SoulCollectorBuddyDefaultProfile');
    const source = new AnimationClip(binding.clip, (binding.frameCount - 1) / binding.frameRate, []);
    const clip = nativeAnimationClip(source, 'profile', binding); assert.equal(clip.duration, 0); assert.equal(clip.tracks.length, 0);
    assert.throws(() => nativeAnimationClip(source, 'profile', { ...binding, restPose: undefined }), /Missing native source/);
  }
});
