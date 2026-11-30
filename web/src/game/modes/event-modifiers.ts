import values from './event-modifier-values.json';
import type { GameData } from '../core/types';

export const EVENT_MODIFIER_VALUES = values;
export interface EventModifierRules {
  readonly fastSuperCharge: boolean;
  readonly unresolved: readonly number[];
}

export function eventModifierRules(build: GameData['build'], indices: readonly number[] = []): EventModifierRules {
  if (build.version !== values.build.version || build.sha !== values.build.sha)
    throw new Error('Event modifiers belong to a different APK build');
  if (indices.some(index => !Number.isInteger(index) || index < -0x80000000 || index > 0x7fffffff))
    throw new Error('Event modifier identity is not an int32');
  return Object.freeze({
    fastSuperCharge: indices.includes(values.fastSuperCharge.index),
    unresolved: Object.freeze([...new Set(indices)].filter(index => index !== values.fastSuperCharge.index)),
  });
}

export function modifierSuperChargeInput(amount: number, fast: boolean) {
  if (!Number.isInteger(amount) || amount < -0x80000000 || amount > 0x7fffffff)
    throw new Error('Super charge input is not an int32');
  const changed = fast
    ? Math.trunc(Math.imul(amount, values.fastSuperCharge.numerator) / values.fastSuperCharge.denominator) | 0
    : amount;
  return amount > 0 && changed < 1 ? 1 : changed;
}
