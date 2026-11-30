import { impactRadius, sourceFlag, sourceNumber } from '../../game/combat/combat-source';
import { distance } from '../../game/core/math';
import type { Match } from '../../game/core/match';
import type { Vec } from '../../game/core/types';

export type AimForm = 'none' | 'cone' | 'line' | 'lob' | 'charge';
export interface AimPrediction {
  form: AimForm;
  angle: number;
  range: number;
  length: number;
  halfAngle: number;
  impactRadius: number;
}

export function aimPrediction(match: Match, aim: Vec, ultimate: boolean): AimPrediction {
  const player = match.player;
  const skill = ultimate ? player.brawler.super : player.brawler.weapon;
  const projectile = ultimate ? player.brawler.superProjectile : player.brawler.projectile;
  const angle = Math.atan2(aim.y - player.y, aim.x - player.x);
  const sourceRange = sourceNumber(skill, 'CastingRange');
  const range = sourceRange > 0 ? sourceRange / 3 : 0;
  const length = Math.min(range, distance(player, aim));
  const spread = skill.Spread?.trim() ? sourceNumber(skill, 'Spread') : 0;
  const halfAngle = spread * Math.PI / 360;
  const radius = impactRadius(match.data, projectile);
  const none = (): AimPrediction => ({ form: 'none', angle, range, length, halfAngle, impactRadius: radius });

  if (['Shield', 'Invisibility', 'AreaBuff', 'StatusEffect'].includes(skill.BehaviorType)) return none();
  if (skill.BehaviorType === 'Charge') return { form: 'charge', angle, range, length, halfAngle, impactRadius: radius };
  if (sourceFlag(projectile.Indirect)) return { form: 'lob', angle, range, length, halfAngle, impactRadius: radius };
  if (spread > 0) return { form: 'cone', angle, range, length, halfAngle, impactRadius: radius };
  if (sourceRange > 0 && ['Attack', 'RapidFireArea'].includes(skill.BehaviorType)) return { form: 'line', angle, range, length, halfAngle: 0, impactRadius: radius };
  return none();
}
