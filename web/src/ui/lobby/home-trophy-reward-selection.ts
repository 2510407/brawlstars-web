import type { Row } from '../../game/core/types';
import { readProgression, validateLedger } from '../../platform/progression/progression';
import { resolveHomeTrophyProgress, type HomeTrophyProgressResult, type HomeTrophyProgressRow } from './home-trophy-progress';
import { TROPHY_BUILD } from '../progression/trophy-world-data';

export const HOME_TROPHY_REWARD_BUILD = {
  version: '70.647.1',
  sha: TROPHY_BUILD.sha,
  milestoneCount: 771,
} as const;

export interface HomeTrophyRewardArt {
  offerType: number;
  exportName: string;
}

export interface HomeTrophyRewardPublisherData {
  build: { version: string; sha: string };
  milestones: Row[];
  artByRewardType: Record<string, HomeTrophyRewardArt>;
  containers: Row[];
}

export interface NormalizedHomeTrophyMilestone extends HomeTrophyProgressRow {
  readonly rawRow: Row;
}

export interface HomeTrophyRewardCatalogue {
  readonly build: Readonly<{ version: string; sha: string }>;
  readonly milestones: readonly NormalizedHomeTrophyMilestone[];
  readonly progressRows: readonly HomeTrophyProgressRow[];
  readonly sourceRows: readonly Row[];
  readonly artByRewardType: Readonly<Record<string, Readonly<HomeTrophyRewardArt>>>;
  readonly containers: readonly Row[];
  readonly rewardTypes: ReadonlySet<string>;
}

export interface HomeTrophyRewardDescriptor {
  row: Row;
  index: number;
  offerType: number;
  exportName: string;
  frameLabel?: string;
}

export interface HomeTrophyRewardSelectionInput {
  total: number;
  peak: number | null;
  pendingDelta: number;
  progression: unknown;
}

export interface HomeTrophyRewardSelection {
  progress: HomeTrophyProgressResult;
  future: HomeTrophyRewardDescriptor | null;
  readyClaimed: HomeTrophyRewardDescriptor | null;
}

const EXPECTED_SPECIAL_OFFER_TYPES: Readonly<Record<string, number>> = {
  RandomStarrDrop: 50,
  RandomSplittingStar: 83,
  StarrDropContainer: 49,
  OverchargeStarrDrop: 47,
};

const CONTAINER_FRAME_LABELS: Readonly<Record<string, string>> = {
  '1': 'rare',
  '2': 'super_rare',
  '3': 'epic',
  '4': 'mythic',
  '5': 'legendary',
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function rawRow(value: unknown, label: string): Row {
  if (!record(value) || Object.values(value).some(field => typeof field !== 'string')) {
    throw new TypeError(`${label} must be a raw string-valued row`);
  }
  return Object.freeze(Object.fromEntries(Object.entries(value)) as Row);
}

function decimalField(value: string | undefined, label: string): number {
  if (value === undefined || !/^(0|[1-9]\d*)$/.test(value)) {
    throw new TypeError(`${label} must be a canonical non-negative decimal string`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number > 0x7fffffff) {
    throw new RangeError(`${label} must fit a non-negative signed 32-bit integer`);
  }
  return number;
}

export function prepareHomeTrophyRewardCatalogue(value: unknown): HomeTrophyRewardCatalogue {
  if (!record(value) || !record(value.build)) throw new TypeError('Home trophy reward publisher build is missing');
  const version = value.build.version, sha = value.build.sha;
  if (version !== HOME_TROPHY_REWARD_BUILD.version || sha !== HOME_TROPHY_REWARD_BUILD.sha) {
    throw new Error('Home trophy reward data belongs to a different build');
  }
  if (!Array.isArray(value.milestones) || value.milestones.length !== HOME_TROPHY_REWARD_BUILD.milestoneCount) {
    throw new Error('Home trophy reward milestone rows are incomplete');
  }
  if (!Array.isArray(value.containers)) throw new TypeError('Home trophy reward containers must be an array');
  if (!record(value.artByRewardType)) throw new TypeError('Home trophy reward art mapping must be an object');

  const milestones: NormalizedHomeTrophyMilestone[] = [];
  const progressRows: HomeTrophyProgressRow[] = [];
  const sourceRows: Row[] = [];
  const rewardTypes = new Set<string>();
  let previousThreshold = -1;
  for (let position = 0; position < value.milestones.length; position++) {
    const row = rawRow(value.milestones[position], `milestones[${position}]`);
    const index = decimalField(row.Index, `milestones[${position}].Index`);
    const threshold = decimalField(row.TrophyCount, `milestones[${position}].TrophyCount`);
    if (index !== position) throw new Error(`Home trophy milestone order/index mismatch at ${position}`);
    if (threshold <= previousThreshold) throw new Error(`Home trophy milestone thresholds are not strictly increasing at ${position}`);
    if (position === 0 && threshold !== 0) throw new Error('Home trophy milestone TM_0 must start at zero trophies');
    previousThreshold = threshold;
    const normalized = Object.freeze({ index, threshold, rawRow: row });
    milestones.push(normalized);
    progressRows.push(Object.freeze({ index, threshold }));
    sourceRows.push(row);
    if (row.RewardType) rewardTypes.add(row.RewardType);
  }

  const artByRewardType = Object.create(null) as Record<string, Readonly<HomeTrophyRewardArt>>;
  for (const [rewardType, item] of Object.entries(value.artByRewardType)) {
    if (!rewardType || !record(item) || !Number.isSafeInteger(item.offerType) || Number(item.offerType) < 0 ||
        Number(item.offerType) > 0x7fffffff || typeof item.exportName !== 'string' || !item.exportName.trim()) {
      throw new TypeError(`Home trophy reward art mapping is invalid: ${rewardType || '(empty)'}`);
    }
    const expected = EXPECTED_SPECIAL_OFFER_TYPES[rewardType];
    if (expected !== undefined && item.offerType !== expected) {
      throw new Error(`Home trophy reward offer type changed for ${rewardType}`);
    }
    artByRewardType[rewardType] = Object.freeze({ offerType: Number(item.offerType), exportName: item.exportName });
  }

  const containers = value.containers.map((container, index) => rawRow(container, `containers[${index}]`));
  return Object.freeze({
    build: Object.freeze({ version, sha }),
    milestones: Object.freeze(milestones),
    progressRows: Object.freeze(progressRows),
    sourceRows: Object.freeze(sourceRows),
    artByRewardType: Object.freeze(artByRewardType),
    containers: Object.freeze(containers),
    rewardTypes,
  });
}

function containerFrame(catalogue: HomeTrophyRewardCatalogue, rewardRow: Row): string | null {
  const matched = catalogue.containers.find(container =>
    container.IsRarityOfferContainer?.toLowerCase() === 'true' &&
    container.Rarity === rewardRow.RewardExtraData);
  if (!matched) return null;
  return CONTAINER_FRAME_LABELS[matched.Rarity] ?? null;
}

function descriptorFor(catalogue: HomeTrophyRewardCatalogue, milestone: HomeTrophyProgressRow | null): HomeTrophyRewardDescriptor | null {
  if (!milestone) return null;
  const normalized = catalogue.milestones[milestone.index];
  if (!normalized || normalized.index !== milestone.index) return null;
  const row = normalized.rawRow, rewardType = row.RewardType;
  if (!rewardType || !catalogue.rewardTypes.has(rewardType)) return null;
  if (!Object.hasOwn(catalogue.artByRewardType, rewardType)) return null;
  const art = catalogue.artByRewardType[rewardType];
  let frameLabel: string | undefined;
  if (rewardType === 'RandomStarrDrop') frameLabel = 'wild';
  else if (rewardType === 'RandomSplittingStar') frameLabel = 'splitting_star';
  else if (rewardType === 'StarrDropContainer') {
    frameLabel = containerFrame(catalogue, row) ?? undefined;
    if (!frameLabel) return null;
  } else if (rewardType === 'OverchargeStarrDrop' && art.exportName === 'reward_profilebutton_50') {
    frameLabel = 'hypercharge';
  }
  return {
    row,
    index: normalized.index,
    offerType: art.offerType,
    exportName: art.exportName,
    ...(frameLabel ? { frameLabel } : {}),
  };
}

export function selectHomeTrophyRewards(
  catalogue: HomeTrophyRewardCatalogue,
  input: HomeTrophyRewardSelectionInput,
): HomeTrophyRewardSelection | null {
  if (input.peak === null || input.peak === undefined) return null;
  const ledger = readProgression(input.progression);
  if (!ledger) return null;
  try {
    validateLedger(ledger, catalogue.sourceRows);
  } catch {
    return null;
  }

  const progress = resolveHomeTrophyProgress({
    rows: catalogue.progressRows,
    total: input.total,
    peak: input.peak,
    pendingDelta: input.pendingDelta,
    claimedIndex: ledger.claimed.length,
  });
  const future = descriptorFor(catalogue, progress.nextRow);
  const readyClaimed = progress.ready && progress.claimedNextRowIndex !== progress.nextRowIndex
    ? descriptorFor(catalogue, progress.claimedNextRow)
    : null;
  return { progress, future, readyClaimed };
}
