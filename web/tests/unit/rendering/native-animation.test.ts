import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, Group, NumberKeyframeTrack, QuaternionKeyframeTrack } from 'three';
import { animationDuration, configureNativeAction, nativeAnimationClip, type NativeAnimationBinding } from '../../../src/render/actors/native-animation';

const binding = (overrides: Partial<NativeAnimationBinding> = {}): NativeAnimationBinding => ({ reference: 'source', field: 'HappyLoopAnim', clip: 'source', file: 'source.glb', frameRate: 2, frameCount: 5, poseOnly: false, sourceStart: 1, sourceEnd: 3, start: 1, end: 3, speed: 1, looping: true, fadeSeconds: 0.1, ...overrides });
const source = new AnimationClip('source', 2, [new NumberKeyframeTrack('.position[x]', [0, 0.5, 1, 1.5, 2], [0, 10, 20, 30, 40])]);

test('an explicitly empty source action writes no bones and cannot disguise missing animated tracks', () => {
  const cfg = binding({ noOp: true, poseOnly: true, frameRate: 0, frameCount: 1, start: 0, end: 0 });
  const empty = new AnimationClip('source', 0, []);
  const actor = new Group(); actor.position.set(3, 4, 5);
  const mixer = new AnimationMixer(actor), action = mixer.clipAction(nativeAnimationClip(empty, 'emptySource', cfg));
  configureNativeAction(action, cfg); action.play();
  mixer.update(0.5);
  assert.deepEqual(actor.position.toArray(), [3, 4, 5]);
  assert.throws(() => nativeAnimationClip(empty, 'invalid', binding()), /Missing native source clip/);
  assert.throws(() => nativeAnimationClip(source, 'invalid', cfg), /Missing native source clip/);
  assert.throws(() => nativeAnimationClip(empty, 'invalid', { ...cfg, restPose: true }), /Invalid empty native source clip/);
  assert.throws(() => nativeAnimationClip(empty, 'invalid', binding({ noOp: true })), /Invalid empty native source clip/);
});

test('native intervals retain inclusive endpoints and interpolate a loop seam back to its own first pose', () => {
  const loop = nativeAnimationClip(source, 'winLoop', binding());
  assert.equal(loop.duration, 1.5);
  assert.deepEqual([...loop.tracks[0].times], [0, 0.5, 1, 1.5]);
  assert.deepEqual([...loop.tracks[0].values], [10, 20, 30, 10]);
  const actor = new Group(), mixer = new AnimationMixer(actor), action = mixer.clipAction(loop);
  configureNativeAction(action, binding()); action.play();
  mixer.update(1.25); assert.equal(actor.position.x, 20);
  mixer.update(0.3); assert.ok(Math.abs(actor.position.x - 11) < 0.0001);
  const once = nativeAnimationClip(source, 'win', binding({ looping: false }));
  assert.equal(once.duration, 1);
  assert.deepEqual([...once.tracks[0].values], [10, 20, 30]);
});

test('separate source intervals have independent actions and source speed scales elapsed playback', () => {
  const actor = new Group(), mixer = new AnimationMixer(actor);
  const first = mixer.clipAction(nativeAnimationClip(source, 'win', binding({ start: 0, end: 1, looping: false })));
  const nextBinding = binding({ speed: 2 });
  const second = mixer.clipAction(nativeAnimationClip(source, 'winLoop', nextBinding));
  assert.notEqual(first, second);
  configureNativeAction(second, nextBinding); second.play(); mixer.update(0.25);
  assert.equal(actor.position.x, 20);
});

test('single-image source poses remain finite and stationary across arbitrary updates', () => {
  const fixed = binding({ start: 2, end: 2 });
  const actor = new Group(), mixer = new AnimationMixer(actor), action = mixer.clipAction(nativeAnimationClip(source, 'idle', fixed));
  configureNativeAction(action, fixed); action.play();
  for (const elapsed of [0, 0.01, 2, 100]) { mixer.update(elapsed); assert.equal(actor.position.x, 20); assert.ok(Number.isFinite(action.time)); }
  assert.equal(animationDuration(fixed), 0);
});

test('native packed rotations use normalized linear interpolation and the shortest quaternion hemisphere', () => {
  const clip = new AnimationClip('source', 1, [new QuaternionKeyframeTrack('.quaternion', [0, 1], [0, 0, 0, 1, 0, -1, 0, 0])]);
  const cfg = binding({ frameRate: 1, frameCount: 2, start: 0, end: 1, looping: false });
  const actor = new Group(), mixer = new AnimationMixer(actor), action = mixer.clipAction(nativeAnimationClip(clip, 'rotate', cfg));
  configureNativeAction(action, cfg); action.play(); mixer.update(0.25);
  assert.ok(Math.abs(actor.quaternion.y + 1 / Math.sqrt(10)) < 0.00001);
  assert.ok(Math.abs(actor.quaternion.w - 3 / Math.sqrt(10)) < 0.00001);
  assert.ok(Math.abs(actor.quaternion.length() - 1) < 0.00001);
  const same = new AnimationClip('source', 1, [new QuaternionKeyframeTrack('.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, -1])]);
  const other = new Group(), otherMixer = new AnimationMixer(other), otherAction = otherMixer.clipAction(nativeAnimationClip(same, 'same', cfg));
  configureNativeAction(otherAction, cfg); otherAction.play(); otherMixer.update(0.5);
  assert.ok(Math.abs(other.quaternion.w - 1) < 0.00001);
});

test('actual Thunder Frogs aliases retain different source intervals instead of replaying the full intro as a loop', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../../public/assets/animation-intervals.json', import.meta.url), 'utf8'));
  const { hero, heroLoop } = manifest.actors.frogwizard.bindings;
  assert.equal(hero.clip, heroLoop.clip);
  assert.equal(hero.start, 0); assert.equal(hero.end, 454);
  assert.equal(heroLoop.start, 378); assert.equal(heroLoop.end, 454);
  assert.equal(animationDuration(hero), 454 / 30);
  assert.equal(animationDuration(heroLoop), 77 / 30);
});

test('source drift, nonfinite speed and unresolved bounds are rejected before model publication', () => {
  assert.throws(() => nativeAnimationClip(source, 'bad', binding({ frameCount: 6 })), /frame count drift/);
  for (const invalid of [{ speed: NaN }, { speed: 0 }, { start: -1 }, { end: 5 }, { end: 0 }, { frameRate: 0 }]) assert.throws(() => animationDuration(binding(invalid)), /Invalid native animation interval/);
});
