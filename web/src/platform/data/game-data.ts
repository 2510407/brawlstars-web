import type { GameData } from '../../game/core/types';
import { GAME_DATA_BUILD } from './game-data-build';
import { applyEffectiveCombatPatch } from './effective-combat-patch';

type CombatData = { areas: GameData['areas']; schemas: Required<NonNullable<GameData['schemas']>> };
interface DeferredCombat { value?: CombatData; request?: Promise<void> }
const deferred = new WeakMap<GameData, DeferredCombat>();
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const schemaKeys = ['characters', 'skills', 'projectiles', 'statuses'] as const;
function combatShape(value: unknown): value is CombatData {
  if (!record(value) || !Array.isArray(value.areas) || !value.areas.length || !value.areas.every(record) || !record(value.schemas)) return false;
  const schemas = value.schemas;
  return exactKeys(schemas, schemaKeys) && schemaKeys.every(key => {
    const table = schemas[key];
    return record(table) && Object.keys(table).length > 0 && Object.values(table).every(record);
  });
}

async function checkedJson<T>(source: { readonly path: string; readonly sha256: string; readonly bytes: number }): Promise<T> {
  const response = await fetch(source.path);
  if (!response.ok) throw new Error(`Game data returned HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (bytes.byteLength !== source.bytes || hash !== source.sha256) throw new Error('Game data source identity changed');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

export async function loadGameData(): Promise<GameData> {
  const core = await checkedJson<unknown>(GAME_DATA_BUILD.core);
  if (!record(core) || !exactKeys(core, ['build', 'roster', 'pets', 'maps', 'themes', 'environmentModels', 'tiles', 'globals', 'brawlBall'])
    || !record(core.build) || core.build.version !== GAME_DATA_BUILD.build.version || core.build.sha !== GAME_DATA_BUILD.build.sha
    || !['roster', 'maps', 'tiles'].every(key => Array.isArray(core[key]) && core[key].length > 0)
    || !['pets', 'themes', 'globals'].every(key => Array.isArray(core[key]))
    || !record(core.environmentModels) || !record(core.brawlBall)) throw new Error('Game data core is incomplete or belongs to another build');
  const state: DeferredCombat = {};
  const game = core as unknown as GameData;
  for (const key of ['areas', 'schemas'] as const) Object.defineProperty(game, key, {
    enumerable: true,
    get() {
      if (!state.value) throw new Error('Combat source data has not been prepared');
      return state.value[key];
    },
  });
  deferred.set(game, state);
  return game;
}

export function ensureCombatData(game: GameData): Promise<void> {
  const state = deferred.get(game);
  if (!state) {
    if (!combatShape(game)) return Promise.reject(new Error('Combat source data is incomplete'));
    try { applyEffectiveCombatPatch(game); return Promise.resolve(); }
    catch (error) { return Promise.reject(error); }
  }
  if (state.value) return Promise.resolve();
  if (!state.request) state.request = checkedJson<unknown>(GAME_DATA_BUILD.combat).then(value => {
    if (!record(value) || !exactKeys(value, ['areas', 'schemas']) || !combatShape(value)) throw new Error('Combat source data is incomplete');
    state.value = value;
    try { applyEffectiveCombatPatch(game); }
    catch (error) { state.value = undefined; throw error; }
  }).catch(error => { state.request = undefined; throw error; });
  return state.request;
}
