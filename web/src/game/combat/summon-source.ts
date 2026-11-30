import values from './summon-source-values.json';
import type {Row, Vec} from '../core/types';

export const SUMMON_SOURCE = values;
export function nativeSummonSine(degrees: number) {
  if (!Number.isSafeInteger(degrees)) throw new Error('Invalid native summon heading');
  const wrapped = (degrees % SUMMON_SOURCE.degrees + SUMMON_SOURCE.degrees) % SUMMON_SOURCE.degrees;
  let index = wrapped >= 180 ? wrapped - 180 : wrapped;
  if (index > 90) index = 180 - index;
  const value = SUMMON_SOURCE.quarterSine[index] * (wrapped >= 180 ? -1 : 1);
  return value === 0 ? 0 : value;
}
export function summonAttackOffset(degrees: number, source: Row) {
  const offset = Number(source.AttackStartEffectOffset);
  if (!source.AttackStartEffectOffset || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Unresolved summon attack-effect offset');
  const length = Math.trunc(Math.fround(Math.fround(SUMMON_SOURCE.worldUnits * offset) / SUMMON_SOURCE.offsetDivisor));
  const x = Math.trunc(nativeSummonSine(degrees + 90) * length / SUMMON_SOURCE.trigUnits), y = Math.trunc(nativeSummonSine(degrees) * length / SUMMON_SOURCE.trigUnits);
  return {x: x === 0 ? 0 : x, y: y === 0 ? 0 : y};
}
export function summonAttackPoint(origin: Vec, angle: number, source: Row) {
  if (![origin.x, origin.y, angle].every(Number.isFinite)) throw new Error('Invalid summon attack-effect origin');
  const degrees = Math.round(angle * 180 / Math.PI), offset = summonAttackOffset(degrees, source);
  return {x: origin.x + offset.x / SUMMON_SOURCE.worldUnits, y: origin.y + offset.y / SUMMON_SOURCE.worldUnits, angle: degrees * Math.PI / 180};
}
