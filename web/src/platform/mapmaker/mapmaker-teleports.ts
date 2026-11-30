export const TELEPORT_CODES = ['c', 'd', 'e', 'f'] as const;
export const TELEPORT_SAVE_TID = 'TID_MAP_EDITOR_SECOND_TELEPORT';
export const TELEPORT_LIMIT_TID = 'TID_MAP_EDITOR_CANNOT_SAVE_MAX_OBJECTS';

export function teleportCounts(rows: readonly string[]): Readonly<Record<string, number>> {
  const counts: Record<string, number> = { c: 0, d: 0, e: 0, f: 0 };
  for (const row of rows) for (const code of row) if (Object.hasOwn(counts, code)) counts[code]++;
  return counts;
}

export const NORMAL_SPECIAL_LIMITS: Readonly<Record<string, number>> = Object.freeze({ c: 2, d: 2, e: 2, f: 2, y: 20 });

export function specialPlacementAtLimit(rows: readonly string[], code: string): boolean {
  if (!Object.hasOwn(NORMAL_SPECIAL_LIMITS, code)) return false;
  let count = 0;
  for (const row of rows) for (const cell of row) if (cell === code) count++;
  return count >= NORMAL_SPECIAL_LIMITS[code];
}

export function teleportSaveIssue(rows: readonly string[]): typeof TELEPORT_SAVE_TID | null {
  const counts = teleportCounts(rows);
  return TELEPORT_CODES.some(code => counts[code] === 1) ? TELEPORT_SAVE_TID : null;
}

export class MapMakerValidationError extends Error {
  constructor(readonly tid: typeof TELEPORT_SAVE_TID, message: string) { super(message); this.name = 'MapMakerValidationError'; }
}
