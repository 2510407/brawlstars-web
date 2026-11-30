import type { LeaderboardProvider, LeaderboardRequest, LeaderboardResult, LeaderboardRow } from '../../ui/social/leaderboard-model';



export const LOCAL_LEADERBOARD_CONTEXT = Object.freeze({ scope: 'region' as const, region: 0, country: 'United States' });
export interface LocalLeaderboardProfile {
  name?: string;
  selected?: string;
  trophies?: Record<string, number>;
  statistics?: { highestTrophies?: number | null };
}

const NAME_A = ['Amber', 'Bramble', 'Cloud', 'Doodle', 'Echo', 'Fable', 'Glimmer', 'Honey', 'Indigo', 'Juno', 'Kite', 'Lumen', 'Mellow', 'Nova', 'Orbit', 'Pebble'];
const NAME_B = ['Arcade', 'Comet', 'Crew', 'Drifter', 'Fox', 'Garden', 'Jelly', 'Jumper', 'Kestrel', 'Lantern', 'Mango', 'Noodle', 'Otter', 'Pixel', 'Quartz', 'Ranger'];
const CLUB_A = ['Bouncy', 'Cosmic', 'Daisy', 'Electric', 'Fuzzy', 'Golden', 'Happy', 'Lucky', 'Midnight', 'Neon', 'Orange', 'Plucky', 'Rapid', 'Sleepy', 'Turbo', 'Waffle'];
const CLUB_B = ['Badgers', 'Comets', 'Dumplings', 'Fireflies', 'Goblins', 'Meteors', 'Mushrooms', 'Penguins', 'Rockets', 'Sprouts', 'Turtles', 'Wombats'];
const BASE_ICON = 'player_icon_00';
const hash = (value: string) => { let n = 2166136261; for (const char of value) n = Math.imul(n ^ char.charCodeAt(0), 16777619); return n >>> 0; };
const unit = (seed: string, salt: string) => hash(`${salt}:${seed}`) / 0x1_0000_0000;
const bounded = (seed: string, salt: string, min: number, max: number) => min + Math.floor(unit(seed, salt) * (max - min + 1));
const safeCount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.min(0x7fffffff, Math.max(0, Math.floor(value))) : 0;

function profileScore(profile: LocalLeaderboardProfile, request: LeaderboardRequest) {
  const trophies = profile.trophies && typeof profile.trophies === 'object' ? profile.trophies : {};
  const total = Math.min(0x7fffffff, Object.values(trophies).reduce((sum, value) => Math.min(0x7fffffff, sum + safeCount(value)), 0));
  if (request.listType === 0 || request.listType === 5) {
    const selected = typeof profile.selected === 'string' ? profile.selected : '';
    const hero = (request.hero ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const heroId = selected.toLowerCase().replace(/[^a-z0-9]/g, '');
    return hero && hero === heroId ? safeCount(trophies[selected]) : 0;
  }
  if (request.group === 'legacy') return safeCount(profile.statistics?.highestTrophies) || total;
  return total;
}

function makeRows(request: LeaderboardRequest): LeaderboardRow[] {
  const scopeSeed = request.scope === 'country' ? request.country.toLowerCase() : `region-${request.region}`;
  const groupSeed = `${scopeSeed}:${request.group}:${request.listType}:${request.hero ?? ''}`;
  const rows: LeaderboardRow[] = [];
  if (request.listType === 2) {
    for (let i = 0; i < 72; i++) {
      const seed = `${groupSeed}:club:${i}`;
      rows.push({ kind: 'club', key: `local-club-${i}`, ordinal: i, self: false,
        score: bounded(seed, 'club-score', 8_000, 92_000) - i * 37,
        club: { name: `${CLUB_A[bounded(seed, 'club-a', 0, CLUB_A.length - 1)]} ${CLUB_B[bounded(seed, 'club-b', 0, CLUB_B.length - 1)]}`, icon: null, members: bounded(seed, 'members', 8, 30) } });
    }
  } else {
    for (let i = 0; i < 72; i++) {
      const seed = `${groupSeed}:player:${i}`;
      const base = request.listType === 0 || request.listType === 5 ? 650 : 12_000;
      const top = request.listType === 0 || request.listType === 5 ? 1_450 : request.group === 'legacy' ? 85_000 : 65_000;
      rows.push({ kind: 'player', key: `local-player-${i}`, ordinal: i, self: false,
        score: Math.max(1, bounded(seed, 'score', base, top) - i * (request.listType === 0 || request.listType === 5 ? 5 : 41)),
        totalPrestige: request.group === 'prestige' ? bounded(seed, 'prestige', 0, 18) : 0,
        player: { name: `${NAME_A[bounded(seed, 'name-a', 0, NAME_A.length - 1)]}${NAME_B[bounded(seed, 'name-b', 0, NAME_B.length - 1)]}${bounded(seed, 'suffix', 1, 99)}`, icon: BASE_ICON } });
    }
  }
  rows.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  return rows.map((row, ordinal) => ({ ...row, ordinal } as LeaderboardRow));
}


export function createLocalLeaderboardProvider(getProfile: () => LocalLeaderboardProfile): LeaderboardProvider {
  return async (request, signal): Promise<LeaderboardResult> => {
    if (signal.aborted) return { kind: 'unavailable' };
    const rows = makeRows(request);
    if (request.listType === 2) return { kind: 'ready', snapshot: { request, rows, personal: null } };
    const profile = getProfile() ?? {};
    const score = profileScore(profile, request);
    const personal: LeaderboardRow = {
      kind: 'player', key: 'local-profile-self', ordinal: rows.filter(row => row.score > score).length, self: true, score,
      totalPrestige: 0,
      player: { name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 16) : 'Player', icon: BASE_ICON },
    };
    return { kind: 'ready', snapshot: { request, rows, personal } };
  };
}


export function readLocalLeaderboardProfile(storage?: Pick<Storage, 'getItem'> | null): LocalLeaderboardProfile {
  try {
    const source = storage === undefined ? globalThis.localStorage : storage;
    const parsed: unknown = JSON.parse(source?.getItem('brawlstars.dev.profile.v1') ?? 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const value = parsed as LocalLeaderboardProfile & { version?: unknown };
    return value.version === 1 ? value : {};
  } catch { return {}; }
}

