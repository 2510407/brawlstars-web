import type { GameData, Row } from '../../game/core/types';
import { STATUS_SUPERS } from '../../game/combat/status-supers';
import { BOLT_WEAPON } from '../../game/combat/bolt-weapon';
import { ATTACK_EFFECTS, type AttackSource } from '../../game/combat/attack-effects';

export type Curve<T> = T | [T, T] | [number, number, number, number, T, T];
export type Triple = [number, number, number];
export interface EmitterComponent { __class: string; [key: string]: unknown }
export interface NativeEmitter {
  emitterDataVersion: number; enemyVersion: string;
  emitter: { components?: EmitterComponent[]; maxParticleCount: number; emitterDelay: number; emitterLoop: boolean; followEmitter: boolean;
    lifetime: Curve<number>; lifetimeJitter: Curve<number>; gravity: Curve<Triple>; mass: number; spawnPointOffset: { x: number; y: number; z: number } };
  movieclip: { name: string; swf: string }[];
  render: { alpha: Curve<number>; alphaFadeout: number; angle: Curve<number>; angleJitter: Curve<number>; rotationSpeed: Curve<number>; rotationSpeedJitter: Curve<number>;
    scale: Curve<number>; scaleJitter: Curve<number>; color: Curve<Triple>; globalScale: number; stretch: [number, number];
    tailLength: Curve<number>; tailLengthJitter: Curve<number>;
    loopMovieClip: boolean; orientToDirection: boolean; blendMode: number; billboardAlign: number; billboardInheritScale: boolean;
    trailEnabled: boolean; trailImage: string; trailReference?: unknown; trailDuration: number; trailWidth: Curve<number>; enable_gradient: boolean };
}
export type EffectComponent =
  | { type: 'MovieClip'; sc: string; clip: string; delay: number; layer: number; scale: [number, number]; groundBasis: boolean; fakeObject3D: boolean; targetedAnimation: boolean; targetOffsetZ: number }
  | { type: 'Emitter'; emitter: string; delay: number; layer: number; scale: number; groundBasis: boolean; fakeObject3D: boolean; useParentSpace: boolean; useParentAngle: boolean }
  | { type: 'Sound'; sound: string; delay: number; studio: boolean; bank: string; soundEvent: string; params: unknown[] }
  | { type: 'Effect'; effect: string; delay: number };
export interface NativeEffect {
  version: number; loop: boolean; followParent: boolean; followParentAngle: boolean; angleToSpawnOffset: boolean; ignoreInitialAngle: boolean;
  shakeOwn: number; shakeOthers: number; hapticOwn: number; hapticOthers: number;
  effectZ: number; useForcedZ: boolean; forcedZ: number; followBone: string; space: number; enemy: string; china: string; components: EffectComponent[];
}
export interface EffectManifest {
  attacks?: Record<string, AttackSource>;
  skills?: Record<string, Row>; statuses?: Record<string, Row>;
  build: GameData['build']; effects: Record<string, NativeEffect>; emitters: Record<string, NativeEmitter>;
  areas: Record<string, Row>; projectiles: Record<string, Row>;
  items?: Record<string, Row>;
  summons?: Record<string, Row>;
  graphs: Record<string, { path: string; sourceSha256: string }>; unresolved: Record<string, string>;
}
const CURVE = { iterations: 24 } as const;
export function validateAttackEffects(manifest: EffectManifest) {
  const expected: Record<string, AttackSource> = ATTACK_EFFECTS.bindings;
  if (!manifest.attacks || Object.keys(manifest.attacks).length !== Object.keys(expected).length) throw new Error('Attack effect bindings are unresolved');
  for (const [id, binding] of Object.entries(expected)) if (JSON.stringify(manifest.attacks[id]) !== JSON.stringify(binding)) throw new Error(`Attack effect binding changed: ${id}`);
}
export const PROJECTILE_EFFECT_FIELDS = ['HitEffectEnv', 'HitEffectChar', 'MaxRangeReachedEffect', 'CancelEffect', 'TrailEffect', 'SpecialTrailEffect', 'SpecialTrailEffect2', 'TargetedToSourceEffect', 'TargetedToSourceEffectOnTarget'] as const;
export const AREA_EFFECT_FIELDS = ['Effect', 'LoopingEffect', 'RemoveEffect', 'HitEffect'] as const;
export const SUMMON_EFFECT_FIELDS = ['SpawnEffect', 'AutoAttackStartEffect', 'TakeDamageEffect', 'DeathEffect'] as const;
export function validateStatusSuperEffects(manifest: EffectManifest) {
  for (const [kind, rows] of [['skills', {...STATUS_SUPERS.skills,[BOLT_WEAPON.skill.Name]:BOLT_WEAPON.skill}], ['statuses', {...STATUS_SUPERS.statusSkins,[BOLT_WEAPON.statusSkin.Name]:BOLT_WEAPON.statusSkin}]] as const) {
    for (const [name, expected] of Object.entries(rows)) {
      const row = manifest[kind]?.[name];
      if (!row || Object.entries(expected).some(([key, value]) => row[key] !== value)) throw new Error(`Status Super effect binding changed: ${kind}/${name}`);
      for (const field of ['UseEffect', 'LoopEffect', 'LoopedEffect']) if (row[field] && !manifest.effects[row[field]]) throw new Error(`Status Super effect source missing: ${name}/${field}`);
    }
  }
}
export function validateSummonEffects(manifest: EffectManifest, data: GameData) {
  if (!manifest.summons || Object.keys(manifest.summons).length !== data.pets.length) throw new Error('Summon effect bindings are unresolved');
  for (const pet of data.pets) {
    const row = manifest.summons[pet.id];
    if (!row || Object.keys(row).length !== Object.keys(pet.character).length || Object.keys(pet.character).some(key => row[key] !== pet.character[key])) throw new Error(`Summon effect binding changed: ${pet.id}`);
    for (const field of SUMMON_EFFECT_FIELDS) if (row[field] && !manifest.effects[row[field]]) throw new Error(`Summon effect source missing: ${pet.id}/${field}`);
  }
}
export const sourceReference = (value: string) => value.split(' | ', 1)[0];

export function nativeParticleRibbonState(render: NativeEmitter['render']): 'disabled' | 'empty' | 'unresolved' {
  if(!render.trailEnabled)return 'disabled';
  if(typeof render.trailImage!=='string')throw new Error('Invalid native particle ribbon image');
  return render.trailImage==='' && !Object.hasOwn(render,'trailReference') ? 'empty' : 'unresolved';
}

export function sampleCurve<T extends number | Triple>(curve: Curve<T>, fraction: number): T {
  if (typeof curve === 'number') return curve as T;
  if (Array.isArray(curve) && curve.length === 3 && curve.every(value => typeof value === 'number' && Number.isFinite(value))) return [...curve] as T;
  if (!Array.isArray(curve) || ![2, 6].includes(curve.length)) throw new Error('Unsupported emitter curve');
  let weight = Math.max(0, Math.min(1, fraction));
  const bezier = (t: number, a: number, b: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  if (curve.length === 6) {
    let low = 0, high = 1;
    for (let n = 0; n < CURVE.iterations; n++) {
      const t = (low + high) / 2;
      if (bezier(t, curve[0], curve[2]) < weight) low = t; else high = t;
    }
    weight = fraction <= 0 ? 0 : fraction >= 1 ? 1 : bezier((low + high) / 2, curve[1], curve[3]);
  }
  const from = curve[curve.length - 2] as T, to = curve[curve.length - 1] as T;
  if (typeof from === 'number' && typeof to === 'number') return (from + (to - from) * weight) as T;
  if (Array.isArray(from) && Array.isArray(to)) return from.map((value, i) => value + (to[i] - value) * weight) as T;
  throw new Error('Mismatched emitter curve endpoints');
}
