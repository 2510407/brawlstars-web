import { COLLECTION_TROPHY_MILESTONES } from '../collection/collection-trophy-milestones';

export const PROFILE_TROPHY_TIERS = { bronze: 250, silver: 500, gold: 750, prestige: 1000, maximum: 4000 } as const;
export function profileTrophyTier(trophies: number) {
  const t = PROFILE_TROPHY_TIERS;
  return trophies < t.bronze ? 0 : trophies < t.silver ? 1 : trophies < t.gold ? 2 : trophies < t.prestige ? 3 : trophies < t.maximum ? Math.floor(trophies / t.prestige) + 3 : 6;
}

export function collectionTrophyProgress(trophies: number) {
  if (!Number.isSafeInteger(trophies) || trophies < 0) throw new Error('Native trophy progress input is invalid');
  return trophies % 1000;
}

export function collectionTrophyFrame(trophies: number, frameCount: number) {
  if (!Number.isSafeInteger(frameCount) || frameCount < 2) throw new Error('Native trophy progress input is invalid');
  return Math.min(frameCount - 1, Math.trunc(collectionTrophyProgress(trophies) * (frameCount - 1) / 1000));
}
export function collectionTrophyPresentation(trophies: number, emblemFrameCount: number) {
  const progress = collectionTrophyProgress(trophies);
  if (!Number.isSafeInteger(emblemFrameCount) || emblemFrameCount < 1) throw new Error('Native trophy emblem input is invalid');
  let index = -1;
  for (const milestone of COLLECTION_TROPHY_MILESTONES) {
    if (milestone.threshold > trophies) break;
    index = milestone.index;
  }
  return { progress, emblemFrame: Math.min(emblemFrameCount - 1, Math.max(0, index + 1)), prestigeCount: index - 2 };
}
