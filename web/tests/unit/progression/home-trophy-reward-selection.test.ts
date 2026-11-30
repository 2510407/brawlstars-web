import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Row } from '../../../src/game/core/types';
import { PROGRESSION_POLICY } from '../../../src/platform/progression/progression';
import {
  HOME_TROPHY_REWARD_BUILD,
  prepareHomeTrophyRewardCatalogue,
  selectHomeTrophyRewards,
  type HomeTrophyRewardPublisherData,
} from '../../../src/ui/lobby/home-trophy-reward-selection';

const trophyWorld = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json', import.meta.url), 'utf8')) as {
  build: { version: string; sha: string };
  milestones: Row[];
  containers: Row[];
};

function publisherData(): HomeTrophyRewardPublisherData {
  return {
    build: { ...trophyWorld.build },
    milestones: structuredClone(trophyWorld.milestones),
    containers: structuredClone(trophyWorld.containers),
    artByRewardType: {
      Bling: { offerType: 45, exportName: 'reward_profilebutton_45' },
      ClubFeature: { offerType: 29, exportName: 'reward_profilebutton_13' },
      Coins: { offerType: 1, exportName: 'reward_profilebutton_1' },
      Credits: { offerType: 38, exportName: 'reward_profilebutton_38' },
      DailyQuestsFeature: { offerType: 44, exportName: 'reward_profilebutton_18' },
      EventSlot: { offerType: 13, exportName: 'reward_profilebutton_13' },
      OverchargeStarrDrop: { offerType: 47, exportName: 'reward_profilebutton_50' },
      PowerPoints: { offerType: 41, exportName: 'reward_profilebutton_12' },
      QuestsFeature: { offerType: 18, exportName: 'reward_profilebutton_18' },
      RandomSplittingStar: { offerType: 83, exportName: 'reward_profilebutton_50' },
      RandomStarrDrop: { offerType: 50, exportName: 'reward_profilebutton_50' },
      StarrDropContainer: { offerType: 49, exportName: 'reward_profilebutton_50' },
    },
  };
}

const emptyLedger = () => ({
  version: 1 as const,
  build: PROGRESSION_POLICY.build,
  balances: { Coins: 0, PowerPoints: 0, Credits: 0, Bling: 0, Diamonds: 0 },
  claimed: [] as number[],
});

function claimedCurrencyLedger(count: number) {
  return { ...emptyLedger(), claimed: Array.from({ length: count }, (_, index) => index + 1) };
}

function findMilestone(catalogue: ReturnType<typeof prepareHomeTrophyRewardCatalogue>, kind: string, start = 0) {
  const row = catalogue.milestones.find(item => item.index >= start && item.rawRow.RewardType === kind);
  assert.ok(row, `expected source milestone for ${kind}`);
  return row;
}

test('publisher data is build-pinned, ordered, monotonic, and normalized once including TM_0', () => {
  const data = publisherData();
  const originalFirst = structuredClone(data.milestones[0]);
  const catalogue = prepareHomeTrophyRewardCatalogue(data);

  assert.deepEqual(catalogue.build, { version: HOME_TROPHY_REWARD_BUILD.version, sha: HOME_TROPHY_REWARD_BUILD.sha });
  assert.equal(catalogue.milestones.length, 771);
  assert.equal(catalogue.milestones[0].index, 0);
  assert.equal(catalogue.milestones[0].threshold, 0);
  assert.deepEqual(catalogue.milestones[0].rawRow, originalFirst);
  assert.equal(catalogue.progressRows.length, 771);
  assert.equal(Object.isFrozen(catalogue.milestones), true);
  assert.equal(Object.isFrozen(catalogue.milestones[0].rawRow), true);

  data.milestones[0].TrophyCount = '99';
  assert.equal(catalogue.milestones[0].threshold, 0, 'prepared numeric rows do not change with later publisher mutation');

  const wrongBuild = publisherData(); wrongBuild.build.sha = 'foreign';
  assert.throws(() => prepareHomeTrophyRewardCatalogue(wrongBuild), /different build/);
  const wrongIndex = publisherData(); [wrongIndex.milestones[1], wrongIndex.milestones[2]] = [wrongIndex.milestones[2], wrongIndex.milestones[1]];
  assert.throws(() => prepareHomeTrophyRewardCatalogue(wrongIndex), /order\/index mismatch/);
  const badThreshold = publisherData(); badThreshold.milestones[1].TrophyCount = '0';
  assert.throws(() => prepareHomeTrophyRewardCatalogue(badThreshold), /strictly increasing/);
  const wrongSpecialType = publisherData(); wrongSpecialType.artByRewardType.OverchargeStarrDrop.offerType = 50;
  assert.throws(() => prepareHomeTrophyRewardCatalogue(wrongSpecialType), /offer type changed/);
});

test('selection uses explicit total, peak, pending delta, and local sequential ledger', () => {
  const catalogue = prepareHomeTrophyRewardCatalogue(publisherData());
  const noProgress = selectHomeTrophyRewards(catalogue, {
    total: 0, peak: 0, pendingDelta: 0, progression: emptyLedger(),
  });
  assert.ok(noProgress);
  assert.equal(noProgress.progress.reachedIndex, 0);
  assert.equal(noProgress.future?.index, 1);
  assert.equal(noProgress.future?.row.Name, 'TM_1');
  assert.equal(noProgress.readyClaimed, null);

  const ready = selectHomeTrophyRewards(catalogue, {
    total: 200, peak: 200, pendingDelta: 5, progression: claimedCurrencyLedger(2),
  });
  assert.ok(ready);
  assert.equal(ready.progress.displayTrophies, 195);
  assert.equal(ready.progress.ready, true);
  assert.equal(ready.readyClaimed?.index, 3);
  assert.equal(ready.readyClaimed?.row, catalogue.milestones[3].rawRow);
  assert.ok(ready.future);
  assert.notEqual(ready.future.index, ready.readyClaimed.index);

  const unavailablePeak = selectHomeTrophyRewards(catalogue, {
    total: 100_000, peak: null, pendingDelta: 0, progression: emptyLedger(),
  });
  assert.equal(unavailablePeak, null, 'total must not be substituted for a missing peak');
  const invalidLedger = selectHomeTrophyRewards(catalogue, {
    total: 100_000, peak: 100_000, pendingDelta: 0, progression: { version: 99 },
  });
  assert.equal(invalidLedger, null, 'invalid local progression must not invent an empty claim list');

  const pendingAdjusted = selectHomeTrophyRewards(catalogue, {
    total: 15, peak: 0, pendingDelta: 5, progression: emptyLedger(),
  });
  assert.ok(pendingAdjusted);
  assert.equal(pendingAdjusted.progress.displayTrophies, 10);
  assert.equal(pendingAdjusted.progress.reachedIndex, 2);
});

test('descriptors retain source rows and use captured special frame selectors', () => {
  const catalogue = prepareHomeTrophyRewardCatalogue(publisherData());
  for (const [type, frame] of [
    ['RandomStarrDrop', 'wild'],
    ['RandomSplittingStar', 'splitting_star'],
    ['OverchargeStarrDrop', 'hypercharge'],
  ] as const) {
    const source = findMilestone(catalogue, type);
    const previous = catalogue.milestones[source.index - 1];
    const atPrevious = selectHomeTrophyRewards(catalogue, {
      total: previous.threshold, peak: previous.threshold, pendingDelta: 0, progression: emptyLedger(),
    });
    assert.ok(atPrevious);
    assert.equal(atPrevious.future?.index, source.index);
    assert.equal(atPrevious.future?.row, source.rawRow);
    assert.equal(atPrevious.future?.offerType, catalogue.artByRewardType[type].offerType);
    assert.equal(atPrevious.future?.exportName, catalogue.artByRewardType[type].exportName);
    assert.equal(atPrevious.future?.frameLabel, frame);
  }
});

test('container descriptors require a matching rarity-offer row and resolve all five labels', () => {
  const original = publisherData();
  const rarityLabels = ['rare', 'super_rare', 'epic', 'mythic', 'legendary'];
  for (let rarity = 1; rarity <= 5; rarity++) {
    const data = structuredClone(original);
    const source = data.milestones.find(row => row.RewardType === 'StarrDropContainer')!;
    source.RewardExtraData = String(rarity);
    const catalogue = prepareHomeTrophyRewardCatalogue(data);
    const before = catalogue.milestones[source.Index === undefined ? 0 : Number(source.Index) - 1];
    const selected = selectHomeTrophyRewards(catalogue, {
      total: before.threshold, peak: before.threshold, pendingDelta: 0, progression: emptyLedger(),
    });
    assert.ok(selected);
    assert.equal(selected.future?.index, Number(source.Index));
    assert.equal(selected.future?.frameLabel, rarityLabels[rarity - 1]);
  }

  const missingContainer = publisherData();
  const containerIndex = missingContainer.milestones.findIndex(row => row.RewardType === 'StarrDropContainer');
  missingContainer.milestones[containerIndex].RewardExtraData = '999';
  const catalogue = prepareHomeTrophyRewardCatalogue(missingContainer);
  const previous = catalogue.milestones[containerIndex - 1];
  const selected = selectHomeTrophyRewards(catalogue, {
    total: previous.threshold, peak: previous.threshold, pendingDelta: 0, progression: emptyLedger(),
  });
  assert.ok(selected);
  assert.equal(selected.future, null, 'there is no visual-type or default-rarity fallback');
});

test('missing mappings and unrecognized reward kinds return null descriptors', () => {
  const missingMapping = publisherData();
  delete missingMapping.artByRewardType.Credits;
  const catalogue = prepareHomeTrophyRewardCatalogue(missingMapping);
  const credits = findMilestone(catalogue, 'Credits');
  const previous = catalogue.milestones[credits.index - 1];
  const selection = selectHomeTrophyRewards(catalogue, {
    total: previous.threshold, peak: previous.threshold, pendingDelta: 0, progression: emptyLedger(),
  });
  assert.ok(selection);
  assert.equal(selection.progress.nextRow?.index, credits.index);
  assert.equal(selection.future, null);

  const unknown = publisherData();
  const index = unknown.milestones.findIndex(row => row.RewardType === 'Credits');
  unknown.milestones[index].RewardType = 'UnrecognizedReward';
  const unknownCatalogue = prepareHomeTrophyRewardCatalogue(unknown);
  const unknownPrevious = unknownCatalogue.milestones[index - 1];
  const unknownSelection = selectHomeTrophyRewards(unknownCatalogue, {
    total: unknownPrevious.threshold, peak: unknownPrevious.threshold, pendingDelta: 0, progression: emptyLedger(),
  });
  assert.ok(unknownSelection);
  assert.equal(unknownSelection.future, null);
});

test('invalid local semantic ledger returns null and selection does not mutate it', () => {
  const sourceData = publisherData();
  const catalogue = prepareHomeTrophyRewardCatalogue(sourceData);
  const invalidButWellShaped = { ...claimedCurrencyLedger(1), claimed: [2] };
  const before = JSON.stringify(invalidButWellShaped);
  const selected = selectHomeTrophyRewards(catalogue, {
    total: 100, peak: 100, pendingDelta: 0, progression: invalidButWellShaped,
  });
  assert.equal(selected, null, 'nonsequential claim history fails readProgression validation');
  assert.equal(JSON.stringify(invalidButWellShaped), before);

  const invalidAgainstRows = publisherData();
  invalidAgainstRows.milestones[1].RewardType = 'UnrecognizedReward';
  const semanticCatalogue = prepareHomeTrophyRewardCatalogue(invalidAgainstRows);
  const semanticallyInvalid = claimedCurrencyLedger(1);
  assert.equal(JSON.stringify(semanticallyInvalid), JSON.stringify({ ...emptyLedger(), claimed: [1] }));
  assert.equal(selectHomeTrophyRewards(semanticCatalogue, {
    total: 100, peak: 100, pendingDelta: 0, progression: semanticallyInvalid,
  }), null, 'well-shaped local history must still match source reward rows');

  const valid = claimedCurrencyLedger(2);
  const validBefore = JSON.stringify(valid);
  selectHomeTrophyRewards(catalogue, { total: 100, peak: 100, pendingDelta: 0, progression: valid });
  assert.equal(JSON.stringify(valid), validBefore);
});
