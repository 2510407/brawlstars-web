import type { GameData, Row } from '../../game/core/types';
import manifest from './effective-combat-patch-manifest.json';

export const EFFECTIVE_COMBAT_PATCH = manifest;

type Table = keyof typeof manifest.tables;
type Mutation = { row: Row; field: string; from: string; to: string; table: Table; name: string };

function rowsFor(game: GameData, table: Table, name: string): Row[] {
  const rows: Row[] = [];
  const schemas = game.schemas;
  if (!schemas) throw new Error('Effective combat patch requires prepared combat schemas');
  if (table === 'characters') {
    if (schemas.characters[name]) rows.push(schemas.characters[name]);
    for (const brawler of game.roster) if (brawler.character.Name === name) rows.push(brawler.character);
    for (const pet of game.pets) if (pet.character.Name === name) rows.push(pet.character);
  } else if (table === 'skills') {
    if (schemas.skills[name]) rows.push(schemas.skills[name]);
    for (const brawler of game.roster) for (const row of [brawler.weapon, brawler.super]) if (row.Name === name) rows.push(row);
    if (game.brawlBall) for (const row of [game.brawlBall.weapon, game.brawlBall.ultimate]) if (row.Name === name) rows.push(row);
  } else if (table === 'projectiles_logic') {
    if (schemas.projectiles[name]) rows.push(schemas.projectiles[name]);
    for (const brawler of game.roster) {
      for (const row of [brawler.projectile, brawler.superProjectile, ...(brawler.projectileVariants ?? []), ...(brawler.superProjectileVariants ?? [])]) if (row.Name === name) rows.push(row);
    }
    if (game.brawlBall?.projectile.Name === name) rows.push(game.brawlBall.projectile);
  } else {
    rows.push(...game.areas.filter(row => row.Name === name));
  }
  return [...new Set(rows)];
}

export function applyEffectiveCombatPatch(game: GameData) {
  if (game.build.version !== manifest.apkVersion || game.build.sha !== manifest.apkFingerprint) {
    throw new Error('Effective combat patch belongs to a different APK build');
  }
  if (!game.schemas) throw new Error('Effective combat patch requires prepared combat schemas');

  const planned: Mutation[] = [];
  for (const table of Object.keys(manifest.tables) as Table[]) {
    const sourceTable = manifest.tables[table];
    for (const change of sourceTable.changes) {
      if (!change.runtimeRepresented || !change.name) continue;
      const rows = rowsFor(game, table, change.name);
      if (!rows.length) throw new Error(`Effective combat patch row missing: ${table}.${change.name}`);
      for (const row of rows) {
        if (row.Name !== change.name) throw new Error(`Effective combat patch row binding mismatch: ${table}.${change.name}`);
        for (const field of change.fields) {
          if (row[field.name] !== field.apk && row[field.name] !== field.cache) {
            throw new Error(`Effective combat patch source mismatch: ${table}.${change.name}.${field.name}`);
          }
          planned.push({ row, field: field.name, from: field.apk, to: field.cache, table, name: change.name });
        }
      }
    }
  }

  for (const mutation of planned) mutation.row[mutation.field] = mutation.to;
}
