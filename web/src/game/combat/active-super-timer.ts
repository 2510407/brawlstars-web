import { shieldSuperPlan } from './shield-super';
import { invisibilitySuperPlan } from './invisibility-super';
import type { Fighter, GameData, Row } from '../core/types';

export const SUPER_TIMER_UNIQUE_PROPERTIES = { rosa: { source: '', value: 0 }, leon: { source: 'IS_NINJA', value: 25 } } as const;

export function activeSuperTimerFrame(data: GameData, fighter: Fighter, state?: { skill: Row; remaining: number }): number | null {
  if (!state) return null;
  const mapping = SUPER_TIMER_UNIQUE_PROPERTIES[fighter.brawler.id as keyof typeof SUPER_TIMER_UNIQUE_PROPERTIES];
  if (!mapping) return null;
  const plan = fighter.brawler.id === 'rosa' ? shieldSuperPlan(data, fighter.brawler) : invisibilitySuperPlan(data, fighter.brawler);
  if (!plan || state.skill !== plan.skill || state.skill.ShowTimerBar !== 'true'
    || (fighter.brawler.character.UniqueProperty ?? '') !== mapping.source) throw new Error('Active Super timer source binding changed');
  if (!Number.isFinite(state.remaining) || state.remaining < 0 || state.remaining > plan.active) throw new Error('Invalid active Super timer state');
  if (state.remaining === 0 || fighter.hp <= 0) return null;
  const current = Math.ceil(state.remaining * 1000), maximum = Math.round(plan.active * 1000);
  return 99 - Math.trunc(99 * current / maximum);
}
