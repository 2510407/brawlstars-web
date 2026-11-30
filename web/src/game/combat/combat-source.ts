import { RULES } from '../core/config';
import { clamp, number } from '../core/math';
import type { Fighter, GameData, Row } from '../core/types';

export const COMBAT_UNITS = { tickMs: 50, milliseconds: 1000, percent: 100, promille: 1000, collisionInset: 50, fixedFlightNumerator: 18000, ticksPerSecond: 20 } as const;
export const COMBAT_POLICY = { dotInterval: 1, collisionStep: 0.15, projectileOrigin: 0.5, petRadius: 0.4, crateRadius: 0.42, defaultCollisionRadius: 120, maximumAreas: 512, maximumChainDepth: 16, epsilon: 1e-7 } as const;
export const SUPPORTED_AREA_TYPES = new Set(['Damage', 'Dot', 'BulletExplosion', 'Effect', 'DelayedDamage', 'HealAndDamage', 'StatusEffect', 'Hot', 'HotAndDot']);

export function sourceSeconds(ms: number) { return ms / COMBAT_UNITS.milliseconds; }
export function sourceTicks(ticks: number) { return sourceSeconds(ticks * COMBAT_UNITS.tickMs); }
export function areaDurationSeconds(row: Row) { return sourceTicks(Math.trunc(sourceNumber(row, 'TimeMs') / COMBAT_UNITS.tickMs)); }
export function sourceFlag(value: string | undefined) { return value?.toLowerCase() === 'true'; }
export function projectileFlightSeconds(projectile: Row, distanceTiles: number) {
  const speed = sourceNumber(projectile, 'Speed');
  if (speed <= 0) throw new Error(`Invalid projectile speed: ${projectile.Name}`);
  const override = sourceNumber(projectile, 'SteerLifeTime');
  if (override > 0) return sourceTicks(override);
  const numerator = sourceFlag(projectile.ConstantFlyTime) ? COMBAT_UNITS.fixedFlightNumerator : COMBAT_UNITS.ticksPerSecond * Math.trunc(distanceTiles * RULES.unitsPerTile);
  return sourceTicks(Math.max(1, Math.trunc((Math.trunc(COMBAT_UNITS.promille * numerator / speed) + COMBAT_UNITS.promille / 2) / COMBAT_UNITS.promille)));
}
export function sourceNumber(row: Row, key: string, defaultValue = 0) {
  if (!row[key]) return defaultValue;
  const value = Number(row[key]);
  if (!Number.isFinite(value)) throw new Error(`Invalid combat value: ${row.Name}.${key}=${row[key]}`);
  return value;
}
export function areaRadii(row: Row): [number, number] {
  if (!row.Radius) return [0, 0];
  const values = row.Radius.split(';').map(Number);
  if (!values.length || values.length > 2 || values.some(n => !Number.isFinite(n) || n < 0)) throw new Error(`Invalid combat radius: ${row.Name}.Radius=${row.Radius}`);
  return [values[0] / RULES.unitsPerTile, (values[1] ?? values[0]) / RULES.unitsPerTile];
}

export function projectileAreaDamage(area: Row, inherited: number, powerMultiplier: number) {
  if (sourceFlag(area.DontOverrideDmg)) return sourceNumber(area, 'Damage');
  const type = sourceNumber(area, 'DamageScaleType');
  if (type === 5) return Math.trunc(sourceNumber(area, 'Damage') * powerMultiplier);
  if (type === 4) return Math.trunc(sourceNumber(area, 'Damage') * inherited / COMBAT_UNITS.percent);
  return inherited;
}

export function projectileAreaNames(projectile: Row) {
  return [projectile.SpawnAreaEffectObject, projectile.SpawnAreaEffectObject2, ...(projectile.SpawnAreaEffectObjectsAdditional ?? '').split(';')].filter((value): value is string => !!value);
}

export function impactRadius(data: GameData, projectile: Row) {
  const area = data.areas.find(area => area.Name === projectile.SpawnAreaEffectObject);
  return area ? areaRadii(area)[0] : 0;
}

export function projectileDamageMultiplier(projectile: Row, traveled: number, range: number) {
  const start = sourceNumber(projectile, 'DamagePercentStart') || COMBAT_UNITS.percent;
  const end = sourceNumber(projectile, 'DamagePercentEnd') || COMBAT_UNITS.percent;
  const from = sourceNumber(projectile, 'DamageChangeStartPromille');
  const to = sourceNumber(projectile, 'DamageChangeEndPromille');
  const progress = clamp(Math.trunc(traveled / Math.max(range, COMBAT_POLICY.epsilon) * COMBAT_UNITS.promille), 0, COMBAT_UNITS.promille);
  const fraction = clamp(progress - from, 0, Math.max(1, to - from)) / Math.max(1, to - from);
  return (start + (end - start) * fraction) / COMBAT_UNITS.percent;
}

export function targetCollisionRadius(row: Row) {
  return Math.max(0, number(row.CollisionRadius, COMBAT_POLICY.defaultCollisionRadius) - COMBAT_UNITS.collisionInset) / RULES.unitsPerTile;
}

export function combatDependencies(fighters: readonly Pick<Fighter, 'brawler'>[], data: GameData) {
  const projectiles = new Set<string>(), areas = new Set<string>();
  const rows = new Map(data.areas.map(row => [row.Name, row]));
  const visitArea = (name: string) => {
    if (areas.has(name)) return;
    areas.add(name);
    const row = rows.get(name);
    if (!row) return;
    for (const key of ['ChainAreaEffect', 'ChainAreaEffect2', 'ChainAreaEffect3']) for (const child of (row[key] ?? '').split(';').filter(Boolean)) visitArea(child);
    if (row.BulletExplosionBullet) visitProjectile(row.BulletExplosionBullet);
  };
  const visitProjectile = (name: string) => {
    if (projectiles.has(name)) return;
    projectiles.add(name);
    const row = data.schemas?.projectiles[name];
    if (!row) return;
    for (const child of projectileAreaNames(row)) visitArea(child);
    if (row.OnCreateAreaEffect) visitArea(row.OnCreateAreaEffect);
  };
  for (const fighter of fighters) for (const skill of [fighter.brawler.weapon, fighter.brawler.super]) {
    for (const name of (skill.Projectiles ?? '').split(';').filter(Boolean)) visitProjectile(name);
    if (skill.AreaEffectObject) visitArea(skill.AreaEffectObject);
  }
    for (const pet of data.pets) if (pet.character.AutoAttackProjectile) visitProjectile(pet.character.AutoAttackProjectile);
  return { projectiles, areas };
}
