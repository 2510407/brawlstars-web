import type { HistoryEntry } from '../profile/history';

export const LOCAL_QUESTS_KEY = 'brawlstars.dev.local-quests.v1';
export type LocalQuestMetric = 'matches' | 'wins' | 'knockouts' | 'modes';
export interface LocalQuest { id: string; title: string; metric: LocalQuestMetric; target: number; progress: number; period: 'daily' | 'season' }
export interface LocalQuestSession { version: 1; dailyDate: string; seasonMonth: string; createdAt: number }
export interface LocalQuestStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
const dailySets: readonly (readonly [string, LocalQuestMetric, number])[][] = [
  [['Finish 2 matches', 'matches', 2], ['Win 1 match', 'wins', 1], ['Get 3 knockouts', 'knockouts', 3]],
  [['Finish 3 matches', 'matches', 3], ['Win 2 matches', 'wins', 2], ['Get 5 knockouts', 'knockouts', 5]],
  [['Play 2 game modes', 'modes', 2], ['Win 1 match', 'wins', 1], ['Get 4 knockouts', 'knockouts', 4]],
];
const seasonSet: readonly [string, LocalQuestMetric, number][] = [
  ['Finish 12 matches', 'matches', 12], ['Win 6 matches', 'wins', 6], ['Get 20 knockouts', 'knockouts', 20],
];
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
export function readLocalQuestSession(value: unknown): LocalQuestSession | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  return row.version === 1 && typeof row.dailyDate === 'string' && validDate(row.dailyDate)
    && typeof row.seasonMonth === 'string' && /^\d{4}-\d{2}$/.test(row.seasonMonth)
    && typeof row.createdAt === 'number' && Number.isSafeInteger(row.createdAt) && row.createdAt >= 0
    ? { version: 1, dailyDate: row.dailyDate, seasonMonth: row.seasonMonth, createdAt: row.createdAt } : null;
}
export function localQuestSession(storage: LocalQuestStorage, now = new Date()) {
  const dailyDate = now.toISOString().slice(0, 10), seasonMonth = dailyDate.slice(0, 7);
  let session = readLocalQuestSession(safeRead(storage));
  if (!session || session.dailyDate !== dailyDate || session.seasonMonth !== seasonMonth) {
    session = { version: 1, dailyDate, seasonMonth, createdAt: now.getTime() };
    try { storage.setItem(LOCAL_QUESTS_KEY, JSON.stringify(session)); } catch {  }
  }
  return session;
}
function safeRead(storage: LocalQuestStorage) { try { const raw = storage.getItem(LOCAL_QUESTS_KEY); return raw ? JSON.parse(raw) as unknown : null; } catch { return null; } }
function amount(metric: LocalQuestMetric, history: readonly HistoryEntry[]) {
  if (metric === 'matches') return history.length;
  if (metric === 'wins') return history.filter(entry => entry.victory).length;
  if (metric === 'knockouts') return history.reduce((total, entry) => total + entry.kills, 0);
  return new Set(history.map(entry => entry.mode)).size;
}
function quest(title: string, metric: LocalQuestMetric, target: number, history: readonly HistoryEntry[], period: LocalQuest['period'], index: number): LocalQuest {
  return { id: `${period}-${index}-${metric}`, title, metric, target, progress: Math.min(target, amount(metric, history)), period };
}
export function localQuests(history: readonly HistoryEntry[], storage: LocalQuestStorage, now = new Date()) {
  const session = localQuestSession(storage, now), day = Date.parse(`${session.dailyDate}T00:00:00Z`), nextDay = day + 86_400_000;
  const month = Date.parse(`${session.seasonMonth}-01T00:00:00Z`), nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const dailyHistory = history.filter(entry => { const time = Date.parse(entry.date); return time >= day && time < nextDay; });
  const seasonHistory = history.filter(entry => { const time = Date.parse(entry.date); return time >= month && time < nextMonth; });
  const set = dailySets[Math.floor(day / 86_400_000) % dailySets.length];
  return {
    session,
    daily: set.map(([title, metric, target], index) => quest(title, metric, target, dailyHistory, 'daily', index)),
    season: seasonSet.map(([title, metric, target], index) => quest(title, metric, target, seasonHistory, 'season', index)),
  };
}
