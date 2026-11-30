import { COMBAT_UNITS } from './combat-source';
import type { BrawlerData, GameData, Row } from '../core/types';

export const SHIELD_SUPER_SOURCE = {
  build: { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' },
  brawler: 'rosa',
  skill: {
    Name: 'RosaUlti',
    BehaviorType: 'Shield',
    EquipType: 'ulti',
    ActiveTime: '4000',
    Cooldown: '50',
    MsBetweenAttacks: '70',
  },
} as const;

export interface ShieldSuperPlan {
  skill: Row;
  active: number;
  cooldown: number;
  percent: number;
}

export function shieldSuperPlan(data: GameData, brawler: BrawlerData): ShieldSuperPlan | null {
  if (brawler.id !== SHIELD_SUPER_SOURCE.brawler) return null;
  if (data.build.version !== SHIELD_SUPER_SOURCE.build.version || data.build.sha !== SHIELD_SUPER_SOURCE.build.sha) {
    throw new Error('Shield Super source build mismatch');
  }

  const expected = SHIELD_SUPER_SOURCE.skill;
  if (brawler.character.Name !== 'Rosa' || brawler.character.UltimateSkill !== expected.Name) {
    throw new Error('Shield Super source character binding mismatch');
  }
  const skill = brawler.super;
  if (!skill || Object.entries(expected).some(([key, value]) => (skill[key] ?? '') !== value)) {
    throw new Error(`Shield Super source row mismatch: ${expected.Name}`);
  }

  return {
    skill,
    active: Number(skill.ActiveTime) / COMBAT_UNITS.milliseconds,
    cooldown: Number(skill.Cooldown) / COMBAT_UNITS.milliseconds,
    percent: Number(skill.MsBetweenAttacks),
  };
}
