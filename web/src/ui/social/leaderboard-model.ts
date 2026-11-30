export const LEADERBOARD_MODEL = {
  maxRows: 5000,
  maxScore: 0x7fffffff,
  maxOrdinal: 0x7ffffffe,
  clubDisplayCapacity: 30,
} as const;

export type LeaderboardGroup = 'prestige' | 'legacy';
export type LeaderboardListType = 0 | 1 | 2 | 5 | 6;
export interface LeaderboardSelection {
  readonly group: LeaderboardGroup;
  readonly listType: LeaderboardListType;
  readonly hero: string | null;
}
export interface LeaderboardRequest extends LeaderboardSelection {
  readonly scope: 'region' | 'country';
  readonly region: number;
  readonly country: string;
}
export interface LeaderboardIdentity {
  readonly name: string;
  readonly icon: string | null;
}
export interface LeaderboardPlayerRow {
  readonly kind: 'player';
  readonly key: string;
  readonly ordinal: number;
  readonly self: boolean;
  readonly score: number;
  readonly totalPrestige: number;
  readonly player: LeaderboardIdentity | null;
}
export interface LeaderboardClubRow {
  readonly kind: 'club';
  readonly key: string;
  readonly ordinal: number;
  readonly self: boolean;
  readonly score: number;
  readonly club: (LeaderboardIdentity & { readonly members: number }) | null;
}
export type LeaderboardRow = LeaderboardPlayerRow | LeaderboardClubRow;
export interface LeaderboardSnapshot {
  readonly request: LeaderboardRequest;
  readonly rows: readonly LeaderboardRow[];
  readonly personal: LeaderboardRow | null;
}
export type LeaderboardResult = { readonly kind: 'ready'; readonly snapshot: LeaderboardSnapshot }
  | { readonly kind: 'unavailable' };
export type LeaderboardProvider = (request: LeaderboardRequest, signal: AbortSignal) => Promise<LeaderboardResult>;

function requireModel(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Leaderboard data: ${message}`);
}
function isHero(type: LeaderboardListType) { return type === 0 || type === 5; }

export function validateLeaderboardSelection(value: LeaderboardSelection): LeaderboardSelection {
  requireModel(value && ['prestige', 'legacy'].includes(value.group), 'invalid group');
  requireModel([0, 1, 2, 5, 6].includes(value.listType), 'unsupported list type');
  requireModel(value.group === 'legacy' ? value.listType === 5 || value.listType === 6 : value.listType <= 2, 'group/type mismatch');
  requireModel(isHero(value.listType) ? typeof value.hero === 'string' && value.hero.length > 0 : value.hero === null, 'hero filter/type mismatch');
  return Object.freeze({ group: value.group, listType: value.listType, hero: value.hero });
}

export function changeLeaderboardGroup(value: LeaderboardSelection, group: LeaderboardGroup): LeaderboardSelection {
  const selection = validateLeaderboardSelection(value);
  requireModel(group === 'prestige' || group === 'legacy', 'invalid target group');
  const listType = group === 'legacy' ? isHero(selection.listType) ? 5 : 6
    : isHero(selection.listType) ? 0 : selection.listType === 2 ? 2 : 1;
  return validateLeaderboardSelection({ group, listType, hero: isHero(listType) ? selection.hero : null });
}

export function changeLeaderboardTab(value: LeaderboardSelection, tab: 'total' | 'heroes' | 'clubs', hero?: string): LeaderboardSelection {
  const selection = validateLeaderboardSelection(value);
  requireModel(['total', 'heroes', 'clubs'].includes(tab), 'invalid tab');
  requireModel(tab !== 'clubs' || selection.group === 'prestige', 'clubs have no legacy tab');
  const listType = tab === 'heroes' ? selection.group === 'legacy' ? 5 : 0
    : tab === 'clubs' ? 2 : selection.group === 'legacy' ? 6 : 1;
  return validateLeaderboardSelection({ group: selection.group, listType, hero: isHero(listType) ? hero ?? selection.hero : null });
}

export function validateLeaderboardRequest(value: LeaderboardRequest): LeaderboardRequest {
  const selection = validateLeaderboardSelection(value);
  requireModel(value.scope === 'region' || value.scope === 'country', 'invalid scope');
  requireModel(Number.isSafeInteger(value.region) && value.region >= 0, 'unresolved region');
  requireModel(typeof value.country === 'string' && value.country.trim().length > 0, 'unresolved country');
  return Object.freeze({ ...selection, scope: value.scope, region: value.region, country: value.country });
}
export function sameLeaderboardRequest(left: LeaderboardRequest, right: LeaderboardRequest) {
  return left.group === right.group && left.listType === right.listType && left.hero === right.hero
    && left.scope === right.scope && left.region === right.region && left.country === right.country;
}

export function validateLeaderboardSnapshot(value: LeaderboardSnapshot, request: LeaderboardRequest): LeaderboardSnapshot {
  const checkedRequest = validateLeaderboardRequest(value?.request);
  requireModel(sameLeaderboardRequest(checkedRequest, validateLeaderboardRequest(request)), 'response belongs to another selection');
  requireModel(Array.isArray(value.rows) && value.rows.length <= LEADERBOARD_MODEL.maxRows, 'invalid row collection');
  const keys = new Set<string>();
  const identity = (entity: LeaderboardIdentity | null) => {
    requireModel(entity === null || typeof entity === 'object' && typeof entity.name === 'string' && entity.name.length > 0
      && (entity.icon === null || typeof entity.icon === 'string' && entity.icon.length > 0), 'invalid identity');
    return entity === null ? null : Object.freeze({ name: entity.name, icon: entity.icon });
  };
  const row = (entry: LeaderboardRow, personal: boolean): LeaderboardRow => {
    requireModel(entry && typeof entry.key === 'string' && entry.key.length > 0, 'unresolved row key');
    requireModel(personal || !keys.has(entry.key), 'duplicate row');
    keys.add(entry.key);
    requireModel(Number.isSafeInteger(entry.ordinal) && entry.ordinal >= -1 && entry.ordinal <= LEADERBOARD_MODEL.maxOrdinal, 'invalid ordinal');
    requireModel(typeof entry.self === 'boolean' && Number.isSafeInteger(entry.score) && entry.score >= 0 && entry.score <= LEADERBOARD_MODEL.maxScore, 'invalid score/self');
    if (checkedRequest.listType === 2) {
      requireModel(entry.kind === 'club', 'club list contains a player');
      const entity = identity(entry.club);
      requireModel(entry.club === null || Number.isInteger(entry.club.members) && entry.club.members >= 0 && entry.club.members <= LEADERBOARD_MODEL.clubDisplayCapacity, 'invalid club fields');
      return Object.freeze({ kind: 'club', key: entry.key, ordinal: entry.ordinal, self: entry.self, score: entry.score,
        club: entity && entry.club ? Object.freeze({ ...entity, members: entry.club.members }) : null });
    }
    requireModel(entry.kind === 'player', 'player list contains a club');
    requireModel(Number.isSafeInteger(entry.totalPrestige) && entry.totalPrestige >= 0 && entry.totalPrestige <= LEADERBOARD_MODEL.maxScore, 'invalid prestige');
    return Object.freeze({ kind: 'player', key: entry.key, ordinal: entry.ordinal, self: entry.self, score: entry.score, totalPrestige: entry.totalPrestige, player: identity(entry.player) });
  };
  const rows = Object.freeze(value.rows.map(entry => row(entry, false)));
  requireModel(value.personal === null || typeof value.personal === 'object', 'unresolved personal row');
  const personal = value.personal === null ? null : row(value.personal, true);
  return Object.freeze({ request: checkedRequest, rows, personal });
}
