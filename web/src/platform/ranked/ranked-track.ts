import source from './ranked-ranks.json';

export interface RankedDivision {
  rank: number;
  minimum: number;
  maximum: number | null;
  group: number;
  label: string;
  icon: string;
  background: string;
  textField: string;
  textTid: string;
}

export const RANKED_DIVISIONS: readonly RankedDivision[] = Object.freeze(source.ranks.map(row => Object.freeze({
  rank: Number(row.Rank), minimum: Number(row.MinELO), maximum: row.MaxELO ? Number(row.MaxELO) : null,
  group: Number(row.CompetitiveGroup), label: row.FrameLabel, icon: row.CompetitiveIcon,
  background: row.CompetitiveBackground, textField: row.RankIconTextField, textTid: row.RankIconTID,
})));

export const RANKED_LEAGUES = Object.freeze(Array.from(new Set(RANKED_DIVISIONS.map(row => row.group)), group =>
  Object.freeze(RANKED_DIVISIONS.filter(row => row.group === group))));

export interface RankedSession {
  points: number;
  highestPoints: number;
  season: number;
  month: number;
  monthRemainingSeconds: number;
  passRemainingSeconds: number;
  passTier: number;
  passProgress: number;
  passRequired: number;
}

export const RANKED_REFERENCE: Readonly<RankedSession> = Object.freeze({
  points: 750, highestPoints: 750, season: 6, month: 1,
  monthRemainingSeconds: (16 * 24 + 15) * 3600, passRemainingSeconds: (80 * 24 + 16) * 3600,
  passTier: 10, passProgress: 150, passRequired: 2000,
});

export function rankedDivision(points: number) {
  if (!Number.isSafeInteger(points) || points < 0) throw new Error('Invalid Ranked points');
  return RANKED_DIVISIONS.find(row => points >= row.minimum && (row.maximum === null || points <= row.maximum))!;
}

export function rankedProgressFrame(divisions: readonly RankedDivision[], points: number, count: number) {
  if (!Number.isInteger(count) || count < 1 || !divisions.length) throw new Error('Invalid Ranked progress timeline');
  const index = divisions.findIndex(row => points >= row.minimum && (row.maximum === null || points <= row.maximum));
  if (index < 0) return points < divisions[0].minimum ? 0 : count - 1;
  const division = divisions[index];
  const first = Math.trunc((index * count - 1) / divisions.length);
  const last = Math.trunc(((index + 1) * count - 1) / divisions.length);
  if (points <= division.minimum || division.maximum === null) return Math.max(0, first);
  return Math.max(0, Math.min(count - 1, first + Math.trunc((points - division.minimum) * (last - first) / (division.maximum - division.minimum))));
}

export function rankedPage(offset: number, pitch: number) {
  return Math.max(0, Math.min(RANKED_LEAGUES.length - 1, Math.round(offset / pitch)));
}

export function rankedSwipePage(start: number, offset: number, velocity: number, pitch: number) {
  const projected = Math.max(-pitch / 2, Math.min(pitch / 2, velocity / 3));
  const target = rankedPage(offset + projected, pitch), initial = rankedPage(start, pitch);
  const distance = offset - start;
  if (target === initial && Math.abs(distance) >= pitch / 10 && velocity * distance >= 0) return rankedPage((initial + Math.sign(distance)) * pitch, pitch);
  return target;
}

export function rankedPageGeometry(offset: number, page: number, pitch: number) {
  const distance = offset / pitch - page;
  return { y: (offset - page * pitch) * 0.069927, progressOpacity: 1 - Math.max(0, Math.min(1, Math.abs(distance) * 10 - 9)) };
}
