import source from './bolt-weapon-values.json';
import { COMBAT_UNITS, sourceNumber, sourceTicks } from './combat-source';
import type { StatusSuperPlan } from './status-supers';
import { nativeStatusModifier } from './status-supers';
import type { BrawlerData, CombatStatus, GameData, Row } from '../core/types';

export const BOLT_WEAPON = source;
const POLICY = { percent: 100 } as const;

export function boltWeaponPlan(data: GameData, brawler: BrawlerData): StatusSuperPlan | null {
  if (brawler.id !== 'bolt') return null;
  if (data.build.version !== source.build.version || data.build.sha !== source.build.sha) throw new Error('Bolt weapon source build mismatch');
  const check = (actual: Row | undefined, expected: Row) => {
    if (!actual || Object.entries(expected).some(([key,value]) => actual[key] !== value)) throw new Error(`Bolt weapon source row mismatch: ${expected.Name}`);
  };
  check(brawler.character,source.character);check(brawler.weapon,source.skill);check(data.schemas?.statuses?.[source.status.Name],source.status);
  const duration=sourceTicks(sourceNumber(source.status,'DurationTicks'));
  if (duration <= 0 || source.skill.ActivationSelfStatusEffects !== source.status.Name) throw new Error('Bolt weapon activation status is invalid');
  return { skill:brawler.weapon,statuses:[data.schemas!.statuses![source.status.Name]],active:sourceNumber(source.skill,'ActiveTime')/COMBAT_UNITS.milliseconds,
    cooldown:(sourceNumber(source.skill,'ActiveTime')+sourceNumber(source.skill,'Cooldown'))/COMBAT_UNITS.milliseconds };
}

export function boltWeaponModifier(base: number, statuses: readonly CombatStatus[], field: 'DamageBoostPercent' | 'UltiChargeBoostPercent') {
  const bound=statuses.filter(s=>s.source.Name===source.status.Name);
  if (!Number.isSafeInteger(base) || base<0) throw new Error('Invalid Bolt weapon modifier input');
  for(const status of bound) if(!Number.isFinite(status.remaining)||Object.entries(source.status).some(([key,value])=>status.source[key]!==value)) throw new Error('Bolt weapon modifier source snapshot changed');
  const scaled=base*(POLICY.percent+nativeStatusModifier(bound,field));
  if(!Number.isSafeInteger(scaled)) throw new Error('Bolt weapon modifier arithmetic overflow');
  return Math.trunc(scaled/POLICY.percent);
}
