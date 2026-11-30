import catalog from '../../data/starr-catalog.json';
import { resolveNativeDelivery, type NativeDeliverySource } from '../data/native-delivery';
import type { Row } from '../../game/core/types';

export const STARR_CATALOG_BUILD = {
  version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  tables: {
    containers: '6df1c8a4e5b3e0fc0b0f20d4a6bc116b91a07beb7b3ab074a4c43ad4dbc5eb44',
    rewards: '70087aa003590073e48327913f0095d6443b70e7296de2f03486cf94c3f63997',
    milestones: 'e2cb160826fbac6fb0f6089652a18f883a329cb879076550146f2f547d7c6081',
  },
  milestoneType: 'RandomStarrDrop', singleDropCount: '1',
} as const;

if (catalog.build.version !== STARR_CATALOG_BUILD.version || catalog.build.sha !== STARR_CATALOG_BUILD.sha
  || Object.entries(STARR_CATALOG_BUILD.tables).some(([key, hash]) => catalog.sources[key as keyof typeof catalog.sources].sha256 !== hash)) throw new Error('Starr reward tables belong to a different APK build');

export function isSingleTrophyStarr(row: Row | undefined) {
  return row?.RewardType === STARR_CATALOG_BUILD.milestoneType && row.RewardCount === STARR_CATALOG_BUILD.singleDropCount
    && row.RewardExtraData === '' && row.RewardData === '';
}

export function resolveTrophyStarrDelivery(source: NativeDeliverySource) {
  const result = resolveNativeDelivery(source);
  if (result.rewards.length !== 1) throw new Error('A single trophy Starr Drop requires one resolved reward');
  const container = catalog.containers.find(row => row.name === result.container)!;
  const reward = result.rewards[0];
  const matches = container.rewards.filter(row => row.TypeName === reward.currency && row.AmountMin !== '' && row.AmountMax !== ''
    && Number.isSafeInteger(Number(row.AmountMin)) && Number.isSafeInteger(Number(row.AmountMax))
    && reward.amount >= Number(row.AmountMin) && reward.amount <= Number(row.AmountMax));
  if (!matches.length) throw new Error('This trophy Starr result requires unresolved reward or fallback fulfillment');
  return { ...result, sourceRewardNames: matches.map(row => row.Name) };
}
