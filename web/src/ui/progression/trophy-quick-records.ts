import { validateLedger, type Progression } from '../../platform/progression/progression';
import type { Row } from '../../game/core/types';
import { TROPHY_BUILD, validateTrophyWorld, type TrophyWorldData } from './trophy-world-data';

export const TROPHY_QUICK_RECORD_POLICY = {
  source: 'apk-renderer-local-profile',
  missingCreditShortcutMinimumFallback: 150,
} as const;

export interface TrophyQuickRecordCandidate {
  rawkind: number;
  active: boolean;
  position: number;
  listA: number;
  listB: number;
  milestoneIndex: number;
  selected: boolean;
  rewardType: string;
  count: string;
  extra: string;
}

export interface TrophyQuickRecordSnapshot {
  available: boolean;
  source: typeof TROPHY_QUICK_RECORD_POLICY.source;
  nextClaim: number;
  lastReached: number;
  candidates: TrophyQuickRecordCandidate[];
  reason?: 'invalid-data' | 'invalid-ledger' | 'unknown-peak';
}

const unavailable = (reason: NonNullable<TrophyQuickRecordSnapshot['reason']>): TrophyQuickRecordSnapshot => ({
  available: false,
  source: TROPHY_QUICK_RECORD_POLICY.source,
  nextClaim: -1,
  lastReached: -1,
  candidates: [],
  reason,
});

function f32(value: number): number {
  const rounded = Math.fround(value);
  if (!Number.isFinite(value) || !Number.isFinite(rounded)) throw new Error('Non-finite Trophy World coordinate');
  return rounded;
}

function integerString(value: string, allowEmpty = false): number | null {
  if (allowEmpty && value === '') return null;
  if (!/^\d+$/.test(value)) throw new Error('Invalid Trophy World numeric field');
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('Invalid Trophy World numeric field');
  return parsed;
}

function validateCompleteSnapshot(data: TrophyWorldData): { rows: Row[]; positions: Map<number, number> } {
  validateTrophyWorld(data, TROPHY_BUILD.sha);
  if (!Array.isArray(data.parts) || !Array.isArray(data.milestones) || data.parts.length === 0 || data.milestones.length === 0) throw new Error('Trophy World snapshot is partial');
  const positions = new Map<number, number>();
  let expectedLeft = 0;
  for (const part of data.parts) {
    if (!Number.isSafeInteger(part.width) || part.width <= 0 || part.left !== expectedLeft || !Array.isArray(part.milestones) || !part.milestones.length) throw new Error('Trophy World part geometry is incomplete');
    f32(part.left);
    f32(part.originX);
    f32(part.viewTop);
    f32(part.viewHeight);
    for (const slot of part.milestones) {
      if (!Number.isSafeInteger(slot.index) || slot.index < 0 || slot.index >= data.milestones.length || positions.has(slot.index)) throw new Error('Trophy World slot link is invalid');
      const row = data.milestones[slot.index];
      if (!row || integerString(row.Index) !== slot.index) throw new Error('Trophy World slot does not match its milestone');
      f32(slot.x);
      f32(slot.y);
      positions.set(slot.index, f32(part.left + slot.x));
    }
    expectedLeft += part.width;
    if (!Number.isSafeInteger(expectedLeft)) throw new Error('Trophy World width is invalid');
  }
  if (positions.size !== data.milestones.length || expectedLeft !== data.width) throw new Error('Trophy World slots do not cover the full road');

  let previousThreshold = -1;
  for (let index = 0; index < data.milestones.length; index += 1) {
    const row = data.milestones[index];
    if (!row || integerString(row.Index) !== index) throw new Error(`Trophy World milestone ${index} is missing`);
    const threshold = integerString(row.TrophyCount);
    if (threshold === null || threshold <= previousThreshold) throw new Error('Trophy World milestone thresholds are invalid');
    previousThreshold = threshold;
    integerString(row.RewardCount, true);
    if (typeof row.RewardType !== 'string' || typeof row.RewardExtraData !== 'string') throw new Error('Trophy World reward metadata is incomplete');
    if (row.RewardType) {
      const art=Object.hasOwn(data.rewardArt,row.RewardType)?data.rewardArt[row.RewardType]:undefined;
      if (!art || integerString(art.OfferType) === null) throw new Error('Trophy World offer metadata is incomplete');
      const offer=Number(art.OfferType);
      if ([38,47,49,83].includes(offer) && (!row.RewardCount || Number(row.RewardCount)<1)) throw new Error('Trophy World shortcut count is incomplete');
      if (offer===49) integerString(row.RewardExtraData);
    }
  }
  if (!data.rewardArt || typeof data.rewardArt !== 'object') throw new Error('Trophy World reward art table is incomplete');
  for (const art of Object.values(data.rewardArt)) {
    if (typeof art?.OfferType !== 'string') throw new Error('Trophy World offer type is incomplete');
    integerString(art.OfferType, true);
  }
  return { rows: data.milestones, positions };
}

function kindForReward(row: Row, data: TrophyWorldData): number | null {
  const art = Object.hasOwn(data.rewardArt, row.RewardType) ? data.rewardArt[row.RewardType] : undefined;
  if (!art || typeof art.OfferType !== 'string' || !/^\d+$/.test(art.OfferType)) return null;
  const offerType = Number(art.OfferType);
  if (offerType === 47) return 3;
  if (offerType === 49) return integerString(row.RewardExtraData, true) !== null && Number(row.RewardExtraData) >= 5 ? 3 : null;
  if (offerType === 83) return 4;
  if (offerType === 38) {
    const count = integerString(row.RewardCount, true);
    return count !== null && count >= TROPHY_QUICK_RECORD_POLICY.missingCreditShortcutMinimumFallback ? 5 : null;
  }
  return null;
}

function makeCandidate(rows: Row[], positions: Map<number, number>, milestoneIndex: number, rawkind: number, active: boolean, selected = false): TrophyQuickRecordCandidate {
  const row = rows[milestoneIndex]!;
  return {
    rawkind,
    active,
    position: positions.get(milestoneIndex)!,
    listA: 0,
    listB: 0,
    milestoneIndex,
    selected,
    rewardType: row.RewardType,
    count: row.RewardCount,
    extra: row.RewardExtraData,
  };
}

export function buildTrophyQuickRecordSnapshot(
  data: TrophyWorldData,
  ledgerValue: Progression | null | undefined,
  highestTrophies: number | null,
): TrophyQuickRecordSnapshot {
  let checked: ReturnType<typeof validateCompleteSnapshot>;
  try { checked = validateCompleteSnapshot(data); } catch { return unavailable('invalid-data'); }

  let ledger: Progression;
  try { ledger = validateLedger(ledgerValue, checked.rows); } catch { return unavailable('invalid-ledger'); }
  if (highestTrophies === null) return unavailable('unknown-peak');
  if (!Number.isSafeInteger(highestTrophies) || highestTrophies < 0) return unavailable('unknown-peak');

  const nextRow = checked.rows.find(row => Number(row.Index) > ledger.claimed.length);
  const nextClaim = nextRow ? Number(nextRow.Index) : -1;
  let lastReached = -1;
  for (const row of checked.rows) if (Number(row.TrophyCount) <= highestTrophies) lastReached = Number(row.Index);

  const candidates: TrophyQuickRecordCandidate[] = [];
  try {
    for (const row of checked.rows) {
      const milestoneIndex = Number(row.Index);
      const rawkind = kindForReward(row, data);
      if (rawkind === null) continue;
    candidates.push(makeCandidate(checked.rows, checked.positions, milestoneIndex, rawkind, nextClaim >= 0 && milestoneIndex >= nextClaim));
    }
  } catch { return unavailable('invalid-data'); }
  const selected = candidates.find(candidate => candidate.active);
  if (selected) selected.selected = true;

  let specialIndex: number;
  if (nextClaim >= 0 && nextClaim <= lastReached) specialIndex = nextClaim;
  else if (nextClaim >= 0 && lastReached + 1 >= nextClaim && lastReached + 1 < checked.rows.length) specialIndex = lastReached + 1;
  else specialIndex = checked.rows.length - 1;
  candidates.push(makeCandidate(checked.rows, checked.positions, specialIndex, 1, true));

  return { available: true, source: TROPHY_QUICK_RECORD_POLICY.source, nextClaim, lastReached, candidates };
}
