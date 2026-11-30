import { AnimationClip, InterpolateLinear, LinearInterpolant, LoopOnce, LoopRepeat, type AnimationAction } from 'three';

export const NATIVE_ANIMATION_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  manifest: '/assets/animation-intervals.json', keyTolerance: 0.00001,
} as const;

export interface NativeAnimationBinding {
  reference: string; field: string; clip: string; file: string;
  frameRate: number; frameCount: number; poseOnly: boolean;
  sourceStart: number; sourceEnd: number; start: number; end: number;
  speed: number; looping: boolean; fadeSeconds: number;
  restPose?: boolean;
  noOp?: boolean;
}
export interface NativeActorAnimations { model: string; modelSha256: string; bindings: Record<string, NativeAnimationBinding> }
export interface NativeAnimationManifest { build: { version: string; sha: string }; actors: Record<string, NativeActorAnimations> }

export function sourceAnimationAction(actor: NativeActorAnimations | undefined, reference: string, field: string) {
  if (!actor || !reference) throw new Error(`Native animation source is missing: ${field}`);
  const entries = Object.entries(actor.bindings);
  const exact = entries.find(([, binding]) => binding.field === field);
  if (exact && exact[1].reference !== reference) throw new Error(`Native animation slot changed: ${field}`);
  const selected = exact ?? entries.find(([, binding]) => binding.reference === reference);
  if (!selected) throw new Error(`Native animation has not been exported: ${field}/${reference}`);
  return { action: selected[0], binding: { ...selected[1] } };
}

export class NativeQuaternionInterpolant extends LinearInterpolant {
  interpolate_(next: number, firstTime: number, time: number, lastTime: number) {
    const values = this.sampleValues as Float32Array, result = this.resultBuffer as Float32Array;
    const first = (next - 1) * 4, last = next * 4, alpha = (time - firstTime) / (lastTime - firstTime);
    let dot = 0;
    for (let i = 0; i < 4; i++) dot += values[first + i] * values[last + i];
    let length = 0;
    for (let i = 0; i < 4; i++) { const value = values[first + i] * (1 - alpha) + values[last + i] * alpha * (dot < 0 ? -1 : 1); result[i] = value; length += value * value; }
    if (!length) { result.fill(0); result[3] = 1; }
    else for (let i = 0; i < 4; i++) result[i] /= Math.sqrt(length);
    return result;
  }
}

export function animationDuration(binding: NativeAnimationBinding) {
  const { start, end, frameCount, frameRate, speed, fadeSeconds, poseOnly } = binding;
  if (![start, end, frameCount].every(Number.isInteger) || start < 0 || end < start || end >= frameCount || !Number.isFinite(frameRate) || frameRate < 0 || !Number.isFinite(speed) || speed <= 0 || !Number.isFinite(fadeSeconds) || fadeSeconds < 0 || poseOnly !== (frameRate === 0)) throw new Error(`Invalid native animation interval: ${binding.reference}`);
  if (poseOnly || end === start) return 0;
  return (end - start + (binding.looping ? 1 : 0)) / frameRate;
}

export function nativeAnimationClip(source: AnimationClip, alias: string, binding: NativeAnimationBinding) {
  const duration = animationDuration(binding);
  if (binding.noOp && (binding.restPose || !binding.poseOnly || binding.frameCount !== 1)) throw new Error(`Invalid empty native source clip: ${binding.reference}`);
  const emptySource = binding.restPose || binding.noOp;
  if (source.name !== binding.clip || (!source.tracks.length && !emptySource) || (source.tracks.length && emptySource)) throw new Error(`Missing native source clip: ${binding.reference}/${binding.clip}`);
  if (!binding.poseOnly && Math.abs(source.duration - (binding.frameCount - 1) / binding.frameRate) > NATIVE_ANIMATION_BUILD.keyTolerance) throw new Error(`Native animation frame count drift: ${binding.reference}`);
  const first = binding.frameRate ? binding.start / binding.frameRate : 0;
  const last = binding.frameRate ? binding.end / binding.frameRate : 0;
  const tracks = source.tracks.map(track => {
    const copy = track.clone(), width = track.getValueSize(), sampler = track.InterpolantFactoryMethodLinear();
    const times: number[] = [0], values = [...sampler.evaluate(first)];
    for (const time of track.times) if (time > first + NATIVE_ANIMATION_BUILD.keyTolerance && time < last - NATIVE_ANIMATION_BUILD.keyTolerance) {
      times.push(time - first); values.push(...sampler.evaluate(time));
    }
    if (last > first) { times.push(last - first); values.push(...sampler.evaluate(last)); }
    if (binding.looping && duration > last - first) { times.push(duration); values.push(...values.slice(0, width)); }
    copy.times = new Float32Array(times); copy.values = new Float32Array(values);
    if (copy.ValueTypeName === 'quaternion') {
      if (width !== 4) throw new Error(`Native quaternion width is unresolved: ${binding.reference}/${track.name}`);
      copy.InterpolantFactoryMethodLinear = result => new NativeQuaternionInterpolant(copy.times, copy.values, 4, result);
      copy.setInterpolation(InterpolateLinear);
    }
    return copy;
  });
  return new AnimationClip(alias, duration, tracks);
}

export function configureNativeAction(action: AnimationAction, binding: NativeAnimationBinding, once = false) {
  const constant = action.getClip().duration === 0;
  action.setEffectiveTimeScale(constant ? 0 : binding.speed);
  action.setLoop(once || constant || !binding.looping ? LoopOnce : LoopRepeat, once || constant || !binding.looping ? 1 : Infinity);
  action.clampWhenFinished = true;
}
