import type { Row } from '../core/types';

export const PROJECTILE_TRAIL_SOURCE = {
  build: { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' },
  elfSha256: 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74',
  initializer: 0xfee67c,
  presentation: 0x86356c,
  state: { normal: 0, special: 1, special2: 2 },
  wordMax: 0xffffffff,
} as const;

export interface ProjectileTrail { slot: 'normal' | 'special'; name: string }

export function nativeProjectileTrails(row: Row, state: number): ProjectileTrail[] {
  if (!Number.isInteger(state) || state < 0 || state > PROJECTILE_TRAIL_SOURCE.wordMax) throw new Error('Invalid projectile trail state word');
  for (const key of ['TrailEffect', 'SpecialTrailEffect', 'SpecialTrailEffect2']) {
    if (row[key] !== undefined && typeof row[key] !== 'string') throw new Error(`Invalid projectile trail resource: ${key}`);
  }
  if (!row.TrailEffect) return [];
  const result: ProjectileTrail[] = [{ slot: 'normal', name: row.TrailEffect }];
  const special = state === PROJECTILE_TRAIL_SOURCE.state.special ? row.SpecialTrailEffect
    : state === PROJECTILE_TRAIL_SOURCE.state.special2 ? row.SpecialTrailEffect2 : '';
  if (special) result.push({ slot: 'special', name: special });
  return result;
}
