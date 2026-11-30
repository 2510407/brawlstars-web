import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sourceAnimationAction, type NativeAnimationManifest } from '../../../src/render/actors/native-animation';

test('selector resolves shared ProfileAnim through its source row instead of falling back to idle', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../../public/assets/animation-intervals.json', import.meta.url), 'utf8')) as NativeAnimationManifest;
  const actor = manifest.actors.bull;
  const result = sourceAnimationAction(actor, 'BullRockProfile', 'ProfileAnim');
  assert.equal(result.action, 'intro');
  assert.equal(result.binding.reference, 'BullRockProfile');
  result.binding.reference = 'changed';
  assert.equal(actor.bindings.intro.reference, 'BullRockProfile', 'The getter must not expose mutable source bindings');
  assert.throws(() => sourceAnimationAction(actor, 'missing', 'ProfileAnim'), /not been exported/);
  assert.throws(() => sourceAnimationAction(actor, 'BullRockIdle', 'HeroScreenAnim'), /slot changed/);
});
