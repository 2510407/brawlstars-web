import type { Fighter, MatchResult, Mode } from '../../game/core/types';

const MODES: readonly Mode[] = ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'];
const SNAPSHOT = { powerLevel: 1, maximumNameLength: 16, soloPlayers: 10, teamPlayers: 6 } as const;

export interface HistoryFighter {
  id: number; brawler: string; name: string; team: number; level: number;
  kills: number; deaths: number; damage: number; trophies?: number;
}
export type HistoryEntry = MatchResult & { brawler: string; date: string; arena?: string; participants?: HistoryFighter[] };

function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function unsigned(value: unknown): value is number { return finite(value) && Number.isSafeInteger(value) && value >= 0; }
function identifier(value: unknown): value is string { return typeof value === 'string' && /^[a-z0-9.]+$/.test(value); }

export function matchParticipants(fighters: readonly Fighter[], playerTrophies: number): HistoryFighter[] {
  return fighters.map(fighter => ({ id: fighter.id, brawler: fighter.brawler.id, name: fighter.name.slice(0, SNAPSHOT.maximumNameLength), team: fighter.team, level: SNAPSHOT.powerLevel, kills: fighter.kills, deaths: fighter.deaths, damage: Math.round(fighter.damageDealt), ...(fighter.id === 0 ? { trophies: playerTrophies } : {}) }));
}

export function readHistoryEntry(value: unknown): HistoryEntry | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (!identifier(row.brawler) || typeof row.date !== 'string' || !Number.isFinite(Date.parse(row.date)) || typeof row.victory !== 'boolean' || !finite(row.trophyChange) || !Number.isSafeInteger(row.trophyChange) || !unsigned(row.kills) || !finite(row.duration) || row.duration < 0 || !unsigned(row.rank) || row.rank < 1 || row.rank > SNAPSHOT.soloPlayers || !finite(row.team) || !Number.isSafeInteger(row.team) || row.ranked !== undefined && typeof row.ranked !== 'boolean' || !MODES.includes(row.mode as Mode)) return null;
  const entry: HistoryEntry = { brawler: row.brawler, date: row.date, victory: row.victory, trophyChange: row.trophyChange, kills: row.kills, duration: row.duration, rank: row.rank, team: row.team, mode: row.mode as Mode, ranked: row.ranked === undefined ? true : row.ranked };
  if (typeof row.arena !== 'string' || !row.arena || !Array.isArray(row.participants)) return entry;
  const members = row.participants as Record<string, unknown>[];
  if (members.length !== (entry.mode === 'Showdown' ? SNAPSHOT.soloPlayers : SNAPSHOT.teamPlayers) || members.some(member => !member || !unsigned(member.id) || !identifier(member.brawler) || typeof member.name !== 'string' || member.name.length > SNAPSHOT.maximumNameLength || !unsigned(member.team) || !unsigned(member.level) || member.level < 1 || !unsigned(member.kills) || !unsigned(member.deaths) || !unsigned(member.damage) || member.trophies !== undefined && !unsigned(member.trophies)) || new Set(members.map(member => member.id)).size !== members.length) return entry;
  if (!members.some(member => member.id === 0 && member.brawler === entry.brawler)) return entry;
  if (entry.mode === 'Showdown' ? new Set(members.map(member => member.team)).size !== SNAPSHOT.soloPlayers : [0, 1].some(team => members.filter(member => member.team === team).length !== SNAPSHOT.teamPlayers / 2)) return entry;
  entry.arena = row.arena;
  entry.participants = members.map(member => ({ id: member.id as number, brawler: member.brawler as string, name: member.name as string, team: member.team as number, level: member.level as number, kills: member.kills as number, deaths: member.deaths as number, damage: member.damage as number, ...(member.trophies === undefined ? {} : { trophies: member.trophies as number }) }));
  return entry;
}
