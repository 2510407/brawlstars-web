import VALUES from './effect-shake-values.json';
import type { EffectManifest, NativeEffect } from './effects-source';

export const EFFECT_SHAKE = VALUES;
const f32 = Math.fround;
export interface ShakeState { remaining: number; x: number; y: number }

export class EffectShakeRandom {
  private readonly state = new Int32Array(EFFECT_SHAKE.random.words);
  private index = 0;
  constructor(seed: number) {
    if (!Number.isInteger(seed) || seed < -2147483648 || seed > 4294967295) throw new Error('Invalid shake random seed');
    let word = seed | 0; this.state[0] = word;
    for (let i = 1; i < this.state.length; i++) { word = (Math.imul(word ^ (word >> 30), EFFECT_SHAKE.random.multiplier) + EFFECT_SHAKE.random.multiplier) | 0; this.state[i] = word; }
  }
  next() {
    const b = EFFECT_SHAKE.random, s = this.state;
    if (this.index === 0) for (let i = 0; i < s.length; i++) {
      const next = s[(i + 1) % s.length], word = (next & 0x7ffffffe) | (s[i] & 0x80000000);
      s[i] = s[(i + b.offset) % s.length] ^ (word >> 1) ^ (next & 1 ? b.twist : 0);
    }
    const word = s[this.index]; this.index = (this.index + 1) % s.length;
    const a = word ^ (word >> 11), v = a ^ ((a << 7) & b.mask7), z = v ^ ((v << 15) & b.mask15);
    return ((z ^ (z >> 18)) & 0x7fffffff) % EFFECT_SHAKE.angleBuckets;
  }
}

export function validateEffectShake(manifest: EffectManifest) {
  if (manifest.build.version !== VALUES.build.version || manifest.build.sha !== VALUES.build.sha) throw new Error('Effect shake build changed');
  const bindings: Record<string, number[]> = VALUES.effects;
  if (Object.keys(manifest.effects).length !== Object.keys(bindings).length) throw new Error('Effect shake catalogue changed');
  for (const [name, expected] of Object.entries(bindings)) {
    const effect = manifest.effects[name];
    if (!effect || [effect.shakeOwn, effect.shakeOthers, effect.hapticOwn, effect.hapticOthers].some((value, i) => value !== expected[i])) throw new Error(`Effect shake binding changed: ${name}`);
  }
}

export function effectShakeDuration(effect: Pick<NativeEffect, 'shakeOwn' | 'shakeOthers'>, own: boolean) {
  const values = [effect.shakeOwn, effect.shakeOthers];
  if (values.some(value => !Number.isInteger(value) || value < 0 || value > 2147483647) || typeof own !== 'boolean') throw new Error('Invalid effect shake snapshot');
  return f32(f32(own ? effect.shakeOwn : effect.shakeOthers) * VALUES.milliseconds);
}

export function advanceEffectShake(remaining: number, dt: number, random: () => number): ShakeState {
  if (![remaining, dt].every(Number.isFinite) || remaining < 0 || dt < 0) throw new Error('Invalid effect shake clock');
  remaining = f32(remaining); dt = f32(dt);
  if (dt <= 0 || remaining <= 0) return { remaining, x: 0, y: 0 };
  const bucket = random();
  if (!Number.isInteger(bucket) || bucket < 0 || bucket >= VALUES.angleBuckets) throw new Error('Invalid effect shake random value');
  const radius = f32(f32(remaining * VALUES.radiusFactor) * VALUES.displayTileY), angle = f32(f32(bucket) * VALUES.angleStep);
  return { remaining: Math.max(0, f32(remaining - dt)), x: f32(f32(Math.cos(angle)) * radius), y: f32(f32(Math.sin(angle)) * radius) };
}

export class EffectShake {
  private state: ShakeState = { remaining: 0, x: 0, y: 0 };
  private samples = 0;
  private triggers = 0;
  private failure: string | null = null;
  constructor(private readonly random: () => number) {}
  request(duration: number) {
    if (!Number.isFinite(duration) || duration < 0) { this.reset(); this.failure = 'Invalid effect shake request'; return false; }
    this.state.remaining = Math.max(this.state.remaining, f32(duration)); if (duration > 0) this.triggers++;
    return true;
  }
  update(dt: number) {
    try {
      const next = advanceEffectShake(this.state.remaining, dt, this.random);
      if (dt > 0 && this.state.remaining > 0) this.samples++;
      this.state = next; this.failure = null; return { x: next.x, y: next.y };
    } catch (error) { this.reset(); this.failure = error instanceof Error ? error.message : String(error); return null; }
  }
  reset() { this.state = { remaining: 0, x: 0, y: 0 }; this.samples = this.triggers = 0; this.failure = null; }
  get diagnostics() { return { ...this.state, samples: this.samples, triggers: this.triggers, failure: this.failure }; }
}
