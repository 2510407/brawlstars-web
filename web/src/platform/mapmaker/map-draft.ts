import type { Arena, GameData } from '../../game/core/types';
import { SPECIAL_PAINT_CODES } from './mapmaker-special-tiles';
import { tileCodeFootprint } from '../../game/arena/grid-tile-definitions';

export interface MapDraft {
  readonly sourceArenaName: string;
  readonly sourceArena: ReadonlyArena;
  readonly paintableTileCodes: readonly string[];
  readonly rows: readonly string[];
}

export type ReadonlyArena = Omit<Arena, 'rows'> & { readonly rows: readonly string[] };

export const LOCAL_ARENA_POLICY = Object.freeze({
  kind: 'friendly',
  ranked: false,
  persistence: 'none',
  serverValidation: 'not-asserted',
  progression: 'not-granted',
} as const);

export interface LocalArenaPlan {
  readonly kind: 'friendly';
  readonly ranked: false;
  readonly sourceArenaName: string;
  readonly localArena: ReadonlyArena;
  readonly policy: typeof LOCAL_ARENA_POLICY;
}

export function sourceTileCodes(game: GameData): readonly string[] {
  if (!game || !Array.isArray(game.tiles)) throw new TypeError('GameData.tiles must be an array');

  const codes = new Set<string>();
  for (const tile of game.tiles) {
    const code = tile?.TileCode;
    if (typeof code !== 'string' || code.length !== 1 || code === '-' || /^\d$/.test(code)) continue;
    codes.add(code);
  }
  for (const tile of game.tiles) {
    const code = SPECIAL_PAINT_CODES[tile.Name];
    if (code) codes.add(code);
    if (tile.Name === 'SpringBoard') for (const code of 'GHKLOPUZ') codes.add(code);
  }
  return Object.freeze([...codes]);
}

export function createMapDraft(game: GameData, sourceArenaName: string): MapDraft {
  const arena = findSourceArena(game, sourceArenaName);
  const sourceArena = freezeArena(arena);
  const paintableTileCodes = sourceTileCodes(game);
  assertValidRows(sourceArena, sourceArena.rows, paintableTileCodes);
  return freezeDraft(sourceArena, paintableTileCodes, sourceArena.rows);
}

export function restoreMapDraft(game: GameData, sourceArenaName: string, rows: readonly string[]): MapDraft {
  const arena = findSourceArena(game, sourceArenaName), source = freezeArena(arena), codes = sourceTileCodes(game);
  assertValidRows(source, rows, codes);
  return freezeDraft(source, codes, rows);
}

export function setMapDraftTile(
  game: GameData,
  draft: MapDraft,
  x: number,
  y: number,
  tileCode: string,
): MapDraft {
  validateDraft(game, draft);

  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) {
    throw new TypeError('Tile coordinates must be safe integers');
  }
  if (y < 0 || y >= draft.rows.length || x < 0 || x >= draft.rows[y].length) {
    throw new RangeError('Tile coordinates are outside the source arena');
  }
  if (typeof tileCode !== 'string' || tileCode.length !== 1 || !draft.paintableTileCodes.includes(tileCode)) {
    throw new TypeError('TileCode is not a paintable code in GameData.tiles');
  }
  const size = tileCodeFootprint(tileCode), width = draft.rows[0].length;
  if (x + size > width || y + size > draft.rows.length) throw new RangeError('Tile footprint is outside the source arena');
  for (let cy = y; cy < y + size; cy++) for (let cx = x; cx < x + size; cx++) {
    if (/^\d$/.test(draft.rows[cy][cx])) throw new RangeError('Source spawn markers cannot be edited');
  }
  const cells = draft.rows.map(row => [...row]);
  for (let ay = 0; ay < draft.rows.length; ay++) for (let ax = 0; ax < width; ax++) {
    if (tileCodeFootprint(draft.rows[ay][ax]) !== 2 || ax >= x + size || ax + 2 <= x || ay >= y + size || ay + 2 <= y) continue;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) cells[ay + dy][ax + dx] = '.';
  }
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) cells[y + dy][x + dx] = '.';
  cells[y][x] = tileCode;
  const rows = cells.map(row => row.join(''));
  assertValidRows(draft.sourceArena, rows, draft.paintableTileCodes);
  return freezeDraft(draft.sourceArena, draft.paintableTileCodes, rows);
}

export function planLocalArena(game: GameData, draft: MapDraft): LocalArenaPlan {
  validateDraft(game, draft);

  const rows = Object.freeze([...draft.rows]);
  const localArena: ReadonlyArena = Object.freeze({ ...draft.sourceArena, rows });
  return Object.freeze({
    kind: 'friendly',
    ranked: false,
    sourceArenaName: draft.sourceArenaName,
    localArena,
    policy: LOCAL_ARENA_POLICY,
  });
}

function validateDraft(game: GameData, draft: MapDraft): void {
  if (!draft || typeof draft !== 'object' || !Object.isFrozen(draft) || !Array.isArray(draft.rows) || !Object.isFrozen(draft.rows)) {
    throw new TypeError('Draft must be a frozen snapshot created by createMapDraft');
  }
  if (!draft.sourceArena || typeof draft.sourceArena !== 'object' || !Object.isFrozen(draft.sourceArena)
      || !Array.isArray(draft.sourceArena.rows) || !Object.isFrozen(draft.sourceArena.rows)) {
    throw new TypeError('Draft source Arena must be a frozen snapshot');
  }
  if (!Array.isArray(draft.paintableTileCodes) || !Object.isFrozen(draft.paintableTileCodes)) {
    throw new TypeError('Draft tile-code mapping must be a frozen snapshot');
  }

  const currentArena = findSourceArena(game, draft.sourceArenaName);
  if (!sameArena(currentArena, draft.sourceArena)) {
    throw new RangeError('Source Arena changed after this draft was created');
  }
  const currentCodes = sourceTileCodes(game);
  if (!sameStrings(currentCodes, draft.paintableTileCodes)) {
    throw new RangeError('GameData tile-code mapping changed after this draft was created');
  }
  assertValidRows(draft.sourceArena, draft.rows, draft.paintableTileCodes);
}

function findSourceArena(game: GameData, name: string): Arena {
  if (!game || !Array.isArray(game.maps)) throw new TypeError('GameData.maps must be an array');
  if (typeof name !== 'string' || name.length === 0) throw new TypeError('A source arena Name is required');

  const matches = game.maps.filter(arena => arena?.Name === name);
  if (matches.length !== 1) throw new RangeError('Source arena Name must match exactly one GameData.maps entry');
  return matches[0];
}

function assertValidRows(
  sourceArena: Pick<ReadonlyArena, 'rows'>,
  rows: readonly string[] | undefined,
  paintableTileCodes: readonly string[],
): asserts rows is readonly string[] {
  if (!Array.isArray(rows) || rows.length === 0 || rows.some(row => typeof row !== 'string')) {
    throw new TypeError('Arena rows must be a non-empty array of strings');
  }

  const width = sourceArena.rows[0]?.length;
  if (!Number.isSafeInteger(width) || width < 1 || rows.length !== sourceArena.rows.length) {
    throw new RangeError('Draft dimensions must match the source arena');
  }
  if (rows.some(row => row.length !== width || [...row].length !== row.length)) {
    throw new RangeError('Rows must keep the source width and use single-code-unit cells');
  }

  const allowed = new Set(paintableTileCodes);
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < width; x++) {
      const code = rows[y][x];
      const sourceCode = sourceArena.rows[y]?.[x];
      const isSourceSpawn = typeof sourceCode === 'string' && /^\d$/.test(sourceCode);
      const isDraftSpawn = /^\d$/.test(code);
      if (isSourceSpawn) {
        if (code !== sourceCode) throw new RangeError('Source spawn markers must remain at their original cells');
      } else if (isDraftSpawn) {
        throw new RangeError('Spawn markers cannot be added to the source arena');
      } else if (!allowed.has(code)) {
        throw new TypeError(`Unknown tile code at (${x}, ${y})`);
      }
      if (tileCodeFootprint(code) === 2) {
        if (x + 1 >= width || y + 1 >= rows.length || rows[y][x + 1] !== '.' || rows[y + 1][x] !== '.' || rows[y + 1][x + 1] !== '.') {
          throw new RangeError(`Invalid special tile footprint at (${x}, ${y})`);
        }
      }
    }
  }
}

function freezeArena(arena: Arena): ReadonlyArena {
  return Object.freeze({ ...arena, rows: Object.freeze([...arena.rows]) });
}

function freezeDraft(sourceArena: ReadonlyArena, paintableTileCodes: readonly string[], rows: readonly string[]): MapDraft {
  return Object.freeze({
    sourceArenaName: sourceArena.Name,
    sourceArena,
    paintableTileCodes,
    rows: Object.freeze([...rows]),
  });
}

function sameArena(arena: Arena, snapshot: ReadonlyArena): boolean {
  return arena.Name === snapshot.Name
    && arena.TID === snapshot.TID
    && arena.Map === snapshot.Map
    && arena.displayName === snapshot.displayName
    && arena.LocationTheme === snapshot.LocationTheme
    && arena.GameModeVariation === snapshot.GameModeVariation
    && sameStrings(arena.rows, snapshot.rows);
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
