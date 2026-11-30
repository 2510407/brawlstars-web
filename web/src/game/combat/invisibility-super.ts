import { COMBAT_UNITS, sourceFlag } from './combat-source';
import type { BrawlerData, GameData, Row } from '../core/types';

export const INVISIBILITY_SUPER_SOURCE = {
  build: { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' },
  brawler: 'leon',
  character: { Name: 'Ninja', ItemName: 'leon', UltimateSkill: 'NinjaUlti' },
  skill: {
    Name: 'NinjaUlti',
    BehaviorType: 'Invisibility',
    EquipType: 'ulti',
    ActiveTime: '6000',
    Cooldown: '50',
    BreakInvisibilityOnAttack: 'true',
    SeeInvisibilityDistance: '1200',
  },
} as const;

export interface InvisibilitySuperPlan {
  skill: Row;
  active: number;
  cooldown: number;
  breakOnAttack: boolean;
  seeDistanceSourceUnits: number;
}

export function invisibilitySuperPlan(data: GameData, brawler: BrawlerData): InvisibilitySuperPlan | null {
  if (brawler.id !== INVISIBILITY_SUPER_SOURCE.brawler) return null;
  if (data.build.version !== INVISIBILITY_SUPER_SOURCE.build.version || data.build.sha !== INVISIBILITY_SUPER_SOURCE.build.sha) {
    throw new Error('Invisibility Super source build mismatch');
  }

  const character = INVISIBILITY_SUPER_SOURCE.character;
  if (brawler.character.Name !== character.Name || brawler.character.ItemName !== character.ItemName || brawler.character.UltimateSkill !== character.UltimateSkill) {
    throw new Error('Invisibility Super source character binding mismatch');
  }

  const expected = INVISIBILITY_SUPER_SOURCE.skill;
  const skill = brawler.super;
  if (!skill || Object.entries(expected).some(([key, value]) => (skill[key] ?? '') !== value)) {
    throw new Error(`Invisibility Super source row mismatch: ${expected.Name}`);
  }

  return {
    skill,
    active: Number(skill.ActiveTime) / COMBAT_UNITS.milliseconds,
    cooldown: Number(skill.Cooldown) / COMBAT_UNITS.milliseconds,
    breakOnAttack: sourceFlag(skill.BreakInvisibilityOnAttack),
    seeDistanceSourceUnits: Number(skill.SeeInvisibilityDistance),
  };
}
