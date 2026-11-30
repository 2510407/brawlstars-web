import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { claimReward, readProgression } from '../../../src/platform/progression/progression';
import { buildTrophyQuickRecordSnapshot, type TrophyQuickRecordSnapshot } from '../../../src/ui/progression/trophy-quick-records';
import type { TrophyWorldData } from '../../../src/ui/progression/trophy-world-data';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json', import.meta.url), 'utf8')) as TrophyWorldData;
const emptyLedger = () => readProgression(undefined)!;
const candidateByMilestone = (snapshot: TrophyQuickRecordSnapshot, index: number) => snapshot.candidates.find(candidate => candidate.milestoneIndex === index && candidate.rawkind !== 1);

test('builds a complete local snapshot from the checked-in Trophy World APK data', () => {
  const snapshot = buildTrophyQuickRecordSnapshot(data, emptyLedger(), 20);
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.source, 'apk-renderer-local-profile');
  assert.equal(snapshot.nextClaim, 1);
  assert.equal(snapshot.lastReached, 4);
  assert.ok(snapshot.candidates.length > 1);
  assert.equal(snapshot.candidates.at(-1)?.rawkind, 1);
  const milestone = data.milestones[3]!;
  const slot = data.parts.flatMap(part => part.milestones.map(value => ({ part, value }))).find(value => value.value.index === 3)!;
  assert.equal(candidateByMilestone(snapshot, 3)?.position, Math.fround(slot.part.left + slot.value.x));
  assert.equal(candidateByMilestone(snapshot, 3)?.count, milestone.RewardCount);
});

test('uses claimed.length for next claim and peak for last reached', () => {
  let ledger = emptyLedger();
  for (const index of [1, 2, 3]) ledger = claimReward(ledger, data.milestones, index, 20);
  const snapshot = buildTrophyQuickRecordSnapshot(data, ledger, 20);
  assert.equal(snapshot.nextClaim, 4);
  assert.equal(snapshot.lastReached, 4);
  assert.equal(candidateByMilestone(snapshot, 3)?.active, false);
  assert.equal(candidateByMilestone(snapshot, 20)?.active, true);
});

test('unknown peak or invalid ledger returns unavailable with no candidates', () => {
  const unknown = buildTrophyQuickRecordSnapshot(data, emptyLedger(), null);
  assert.equal(unknown.available, false);
  assert.equal(unknown.reason, 'unknown-peak');
  assert.deepEqual(unknown.candidates, []);

  const invalid = buildTrophyQuickRecordSnapshot(data, { version: 1 } as never, 1000);
  assert.equal(invalid.available, false);
  assert.equal(invalid.reason, 'invalid-ledger');
  assert.deepEqual(invalid.candidates, []);
});

test('all-claimed ledger has no next claim and does not activate reward candidates', () => {
  const allCoinData = structuredClone(data);
  for (let index = 1; index < allCoinData.milestones.length; index += 1) {
    if (index === 4 || index === 6) continue;
    allCoinData.milestones[index]!.RewardType = 'Coins';
    allCoinData.milestones[index]!.RewardCount = '1';
    allCoinData.milestones[index]!.RewardExtraData = '';
  }
  const ledger = { ...emptyLedger(), claimed: Array.from({ length: 770 }, (_, index) => index + 1) };
  const snapshot = buildTrophyQuickRecordSnapshot(allCoinData, ledger, Number(allCoinData.milestones.at(-1)!.TrophyCount));
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.nextClaim, -1);
  assert.ok(snapshot.candidates.filter(candidate => candidate.rawkind !== 1).every(candidate => !candidate.active));
  assert.equal(snapshot.candidates.at(-1)?.rawkind, 1);
  assert.equal(snapshot.candidates.at(-1)?.active, true);
  const lowPeak=buildTrophyQuickRecordSnapshot(allCoinData,ledger,0);
  assert.equal(lowPeak.candidates.at(-1)?.milestoneIndex,770,'a negative nextClaim forces all segment states to 5 even with a low local peak');
});

test('maps exact offer types and applies the local 150 credit fallback threshold', () => {
  const snapshot = buildTrophyQuickRecordSnapshot(data, emptyLedger(), 100000);
  assert.equal(candidateByMilestone(snapshot, 3)?.rawkind, 5);
  assert.equal(candidateByMilestone(snapshot, 41), undefined);
  for (const candidate of snapshot.candidates.filter(value => value.rawkind === 5)) assert.ok(Number(candidate.count) >= 150);

  const splittingRewardIndex = data.milestones.findIndex(row => data.rewardArt[row.RewardType]?.OfferType === '83');
  assert.ok(splittingRewardIndex >= 0);
  assert.equal(candidateByMilestone(snapshot, splittingRewardIndex)?.rawkind, 4);
  const containerIndex = data.milestones.findIndex(row => data.rewardArt[row.RewardType]?.OfferType === '49' && Number(row.RewardExtraData) >= 5);
  assert.ok(containerIndex >= 0);
  assert.equal(candidateByMilestone(snapshot, containerIndex)?.rawkind, 3);
});

test('marks the first active offer and selects the special pointer from reached state', () => {
  let ledger = emptyLedger();
  for (const index of [1, 2, 3]) ledger = claimReward(ledger, data.milestones, index, 20);
  const reached = buildTrophyQuickRecordSnapshot(data, ledger, 20);
  const selectedOffer = reached.candidates.find(candidate => candidate.selected)!;
  assert.equal(selectedOffer.active, true);
  assert.equal(selectedOffer.milestoneIndex, Math.min(...reached.candidates.filter(candidate => candidate.rawkind !== 1 && candidate.active).map(candidate => candidate.milestoneIndex)));
  assert.equal(reached.candidates.at(-1)?.milestoneIndex, 4);

  const nextUnreached = buildTrophyQuickRecordSnapshot(data, ledger, 15);
  assert.equal(nextUnreached.lastReached, 3);
  assert.equal(nextUnreached.candidates.at(-1)?.milestoneIndex, 4);
});

test('rejects incomplete slot geometry without leaking partial candidates', () => {
  const partial = structuredClone(data);
  partial.parts[0]!.milestones[0]!.x = Number.NaN;
  const snapshot = buildTrophyQuickRecordSnapshot(partial, emptyLedger(), 20);
  assert.equal(snapshot.available, false);
  assert.equal(snapshot.reason, 'invalid-data');
  assert.deepEqual(snapshot.candidates, []);
  const missingOffer=structuredClone(data);delete missingOffer.rewardArt.Credits;
  assert.equal(buildTrophyQuickRecordSnapshot(missingOffer,emptyLedger(),20).reason,'invalid-data');
});
