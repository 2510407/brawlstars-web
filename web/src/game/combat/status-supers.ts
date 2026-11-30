import source from './status-super-values.json';
import { COMBAT_UNITS, sourceFlag, sourceNumber, sourceTicks, areaDurationSeconds, areaRadii } from './combat-source';
import type { BrawlerData, CombatStatus, GameData, Row } from '../core/types';

export const STATUS_SUPERS = source;
export const STATUS_SUPER_POLICY = { sampleIntervalTicks: 1 } as const;
const POLICY = { percent: 100, minimumDamage: 0 } as const;
export interface StatusSuperPlan { skill: Row; statuses: Row[]; area?: Row; cooldown: number; active: number }

export function statusSuperPlan(data: GameData, brawler: BrawlerData): StatusSuperPlan | null {
  const binding = (source.bindings as Record<string, typeof source.bindings.max>)[brawler.id];
  if (!binding) return null;
  if (data.build.version !== source.build.version || data.build.sha !== source.build.sha) throw new Error('Status Super source build mismatch');
  const check = (actual: Row | undefined, expected: Row) => {
    if (!actual || Object.entries(expected).some(([key, value]) => (actual[key] ?? '') !== value)) throw new Error(`Status Super source row mismatch: ${expected.Name}`);
    return actual;
  };
  const skill = check(brawler.super, source.skills[binding.skill as keyof typeof source.skills]);
  const statuses = (skill.ActivationSelfStatusEffects ?? '').split(';').filter(Boolean).map(name => check(data.schemas?.statuses?.[name], (source.statuses as Record<string, Row>)[name]));
  const area = skill.AreaEffectObject ? check(data.areas.find(row => row.Name === skill.AreaEffectObject), source.areas.SpeedyUltiArea) : undefined;
  if (area) {
    if (areaDurationSeconds(area) <= 0 || areaRadii(area)[0] <= 0) throw new Error('Status Super area duration/radius is invalid');
    for (const key of ['StatusEffectSelf', 'StatusEffectAlly', 'StatusEffectEnemy']) if (area[key]) check(data.schemas?.statuses?.[area[key]], (source.statuses as Record<string, Row>)[area[key]]);
  }
  for (const status of statuses) if (sourceTicks(sourceNumber(status, 'DurationTicks')) <= 0) throw new Error('Status Super duration is invalid');
  return { skill, statuses, area, cooldown: sourceNumber(skill, 'Cooldown') / COMBAT_UNITS.milliseconds, active: sourceNumber(skill, 'ActiveTime') / COMBAT_UNITS.milliseconds };
}

export function nativeStatusModifier(statuses: readonly Pick<CombatStatus, 'source' | 'remaining'>[], field: string) {
  let sum = 0, maximum = 0;
  for (const status of statuses) {
    if (status.remaining <= 0) continue;
    const value = sourceNumber(status.source, field);
    if (!Number.isSafeInteger(value)) throw new Error(`Invalid status modifier: ${field}`);
    if (sourceFlag(status.source.Stacking)) sum += value;
    else maximum = Math.max(maximum, value);
  }
  return Math.max(sum, maximum);
}

export function statusMoveSpeed(base: number, statuses: readonly CombatStatus[]) {
  const increasedBase = Math.trunc(base * (POLICY.percent + nativeStatusModifier(statuses, 'BaseSpeedIncreasePercent')) / POLICY.percent);
  const positive = nativeStatusModifier(statuses, 'SpeedBoostAbsolute') + Math.trunc(increasedBase * nativeStatusModifier(statuses, 'SpeedBoostPercent') / POLICY.percent);
  const negative = nativeStatusModifier(statuses, 'SpeedReduceAbsolute') + Math.trunc(increasedBase * nativeStatusModifier(statuses, 'SpeedReducePercent') / POLICY.percent);
  return Math.max(0, increasedBase + positive - negative);
}

export function statusShieldDamage(damage: number, statuses: readonly CombatStatus[], skillShieldPercent = 0) {
  if (!Number.isFinite(skillShieldPercent) || skillShieldPercent < 0 || skillShieldPercent > POLICY.percent) throw new Error('Invalid skill shield percentage');
  const shield = Math.min(POLICY.percent, Math.max(nativeStatusModifier(statuses, 'ShieldPercent'), skillShieldPercent));
  return Math.max(POLICY.minimumDamage, Math.trunc(damage * (POLICY.percent - shield) / POLICY.percent));
}
