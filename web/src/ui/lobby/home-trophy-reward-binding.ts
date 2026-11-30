import type { ProfileStore } from '../../platform/profile/profile';
import type { NativeAssets } from '../shell/native-assets';
import { HOME_TROPHY_REWARD_BUILD } from './home-trophy-reward-build';
import { selectHomeTrophyRewards } from './home-trophy-reward-selection';
import { homeTrophyRewardFragment } from './home-trophy-reward-render';

const ROAD = 'mainscreen_hud_top_left/button_trophy_road';
export const HOME_TROPHY_CONTAINER = ROAD + '/trophy_container';
export const HOME_TROPHY_REWARD_PATHS = [ROAD + '/icon_league_reward', HOME_TROPHY_CONTAINER + '/icon_league_reward_big'] as const;

export function homeTrophyRewardSelection(assets: NativeAssets, store: ProfileStore) {
  const catalogue = assets.homeTrophyRewardCatalogue;
  const total = store.trophies, peak = store.value.statistics.highestTrophies;
  if (!catalogue || peak === null || ![total, peak].every(n => Number.isInteger(n) && n >= 0 && n <= 0x7fffffff)) return null;
  return selectHomeTrophyRewards(catalogue, { total, peak, pendingDelta: 0, progression: store.value.progression });
}

export function homeTrophyRewardBindings(assets: NativeAssets, store: ProfileStore) {
  const selection = homeTrophyRewardSelection(assets, store);
  const fragments = new Map<string, string>();
  const transforms = new Map<string, [number, number, number, number, number, number]>();
  const rewards = [selection?.future, selection?.readyClaimed];
  const placeholders = assets.ui.describe('mainscreen_hud_top_left', 5);
  for (const [index, path] of HOME_TROPHY_REWARD_PATHS.entries()) {
    const reward = rewards[index], scene = reward && assets.homeTrophyReward(reward.exportName);
    const placeholder = placeholders.find(entry => entry.path === path);
    if (!placeholder) throw new Error(`Home trophy reward insertion point is missing: ${path}`);
    const parentPath = path.slice(0, path.lastIndexOf('/')), parent = placeholders.find(entry => entry.path === parentPath)!;
    const clip = assets.ui.data.clips[parent.id], childIndex = clip.names.indexOf(path.slice(path.lastIndexOf('/') + 1));
    const element = clip.frames.flat().find(element => element[0] === childIndex);
    if (!element) throw new Error(`Home trophy reward source placement is missing: ${path}`);
    const placement = assets.ui.data.matrices[element[1]];
    transforms.set(path, [1, 0, 0, 1, 0, 0]);
    fragments.set(path, reward && scene ? homeTrophyRewardFragment(assets.ui, placeholder.id, scene, reward, placement) : '');
  }
  return { selection, fragments, transforms };
}

export async function prepareHomeTrophyRewards(assets: NativeAssets, store: ProfileStore) {
  await assets.ensureHomeTrophyRewardCatalogue(HOME_TROPHY_REWARD_BUILD.data);
  const selection = homeTrophyRewardSelection(assets, store);
  const names = new Set([selection?.future?.exportName, selection?.readyClaimed?.exportName].filter((name): name is keyof typeof HOME_TROPHY_REWARD_BUILD.roots => !!name && name in HOME_TROPHY_REWARD_BUILD.roots));
  await Promise.all([...names].map(name => assets.ensureHomeTrophyReward(name, HOME_TROPHY_REWARD_BUILD.roots[name], HOME_TROPHY_REWARD_BUILD.graphs[name])));
}
