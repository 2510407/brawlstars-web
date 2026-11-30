import source from './attack-effect-values.json';
import { nativeSummonSine, SUMMON_SOURCE } from './summon-source';
import type { BrawlerData, GameData, Row, Vec } from '../core/types';

export const ATTACK_EFFECTS = source;
export type AttackRole = 'weapon' | 'super';
export interface AttackBinding { source: Row; primary: string; secondary: string; use: string; skillSkin: Row }
export interface AttackSource { character: Row; skin: Row; weapon: AttackBinding; super: AttackBinding }
const BINDINGS: Record<string, AttackSource> = source.bindings;
const POLICY = { radiansToDegrees: 180 / Math.PI, directionLength: 1000 } as const;

export function attackEffectBinding(data: GameData, brawler: BrawlerData, role: AttackRole): AttackBinding {
  if (data.build.version !== source.build.version || data.build.sha !== source.build.sha) throw new Error('Attack effect source build mismatch');
  const expected = BINDINGS[brawler.id] ?? Object.values(BINDINGS).find(row=>row.character.Name===brawler.character.Name);
  if (!expected) throw new Error(`Attack effect source missing: ${brawler.id}`);
  for (const [actual, row] of [[brawler.character, expected.character], [brawler.skinConf, expected.skin], [brawler[role], expected[role].source]] as const) {
    if (!actual || Object.entries(row).some(([key, value]) => actual[key] !== value)) throw new Error(`Attack effect source row mismatch: ${row.Name}`);
  }
  return expected[role];
}

export function attackEffectOffset(degrees: number, forward: number, side: number, dual: boolean, alternate: number): Vec {
  if (![degrees, forward, side, alternate].every(Number.isSafeInteger) || forward < 0 || ![0, 1].includes(alternate)) throw new Error('Invalid attack effect offset');
  let x = nativeSummonSine(degrees + 90), y = nativeSummonSine(degrees);
  const trunc = (n: number) => Math.trunc(n) || 0;
  if (!dual) return { x: trunc(x * forward / SUMMON_SOURCE.trigUnits), y: trunc(y * forward / SUMMON_SOURCE.trigUnits) };
  x = trunc(x * POLICY.directionLength / SUMMON_SOURCE.trigUnits); y = trunc(y * POLICY.directionLength / SUMMON_SOURCE.trigUnits);
  const length = Math.floor(Math.sqrt(x * x + y * y));
  const fx = length ? trunc(x * forward / length) : x, fy = length ? trunc(y * forward / length) : y;
  const px = -y, py = x, perpendicular = Math.floor(Math.sqrt(px * px + py * py));
  const lateralX = perpendicular ? trunc(px * side / perpendicular) : px, lateralY = perpendicular ? trunc(py * side / perpendicular) : py;
  return { x: fx + (alternate ? -lateralX : lateralX), y: fy + (alternate ? -lateralY : lateralY) };
}

export function attackEffectPoint(origin: Vec, angle: number, character: Row, binding: AttackBinding, alternate: number) {
  if (![origin.x, origin.y, angle].every(Number.isFinite)) throw new Error('Invalid attack effect origin');
  const value = (key: string) => { const n = Number(character[key]); if (!Number.isSafeInteger(n)) throw new Error(`Invalid attack effect field: ${key}`); return n; };
  const forward = Math.trunc(Math.fround(Math.fround(SUMMON_SOURCE.worldUnits * value('AttackStartEffectOffset')) / SUMMON_SOURCE.offsetDivisor));
  const degrees = Math.round(angle * POLICY.radiansToDegrees), dual = binding.source.TwoGuns.toLowerCase() === 'true';
  const offset = attackEffectOffset(degrees, forward, value('TwoWeaponAttackEffectOffset'), dual, alternate);
  return { x: origin.x + offset.x / SUMMON_SOURCE.worldUnits, y: origin.y + offset.y / SUMMON_SOURCE.worldUnits, angle: degrees / POLICY.radiansToDegrees, offset, dual };
}
