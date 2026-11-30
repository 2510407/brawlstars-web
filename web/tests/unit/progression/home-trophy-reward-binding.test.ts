import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI } from '../../../src/ui/core/native';
import type { NativeAssets } from '../../../src/ui/shell/native-assets';
import { prepareHomeTrophyRewardCatalogue } from '../../../src/ui/lobby/home-trophy-reward-selection';
import { HOME_TROPHY_REWARD_BUILD } from '../../../src/ui/lobby/home-trophy-reward-build';
import { HOME_TROPHY_REWARD_PATHS, homeTrophyRewardBindings } from '../../../src/ui/lobby/home-trophy-reward-binding';

const read = (path: string) => JSON.parse(readFileSync(new URL('../public' + path, new URL("../../", import.meta.url)), 'utf8'));
const ui = new NativeUI(read('/assets/native/ui.json'));
const catalogue = prepareHomeTrophyRewardCatalogue(read(HOME_TROPHY_REWARD_BUILD.data.path));
const scenes = new Map(Object.entries(HOME_TROPHY_REWARD_BUILD.graphs).map(([name, graph]) => [name, new NativeUI(read(graph.path))]));
const assets = {ui, homeTrophyRewardCatalogue: catalogue, homeTrophyReward: (name: string) => scenes.get(name) ?? null} as NativeAssets;

test('home bindings select source reward art and retain both asynchronous insertion points', () => {
  const store = new ProfileStore();
  store.value.trophies = {}; store.value.statistics.highestTrophies = 0; store.value.progression = undefined;
  const before = JSON.stringify(store.value), initial = homeTrophyRewardBindings(assets, store);
  assert.equal(initial.selection?.future?.exportName, 'reward_profilebutton_12');
  assert.equal(initial.selection?.progress.ready, false);
  assert.match(initial.fragments.get(HOME_TROPHY_REWARD_PATHS[0])!, /data-home-trophy-index="1"/);
  assert.equal(initial.fragments.get(HOME_TROPHY_REWARD_PATHS[1]), '');
  assert.deepEqual([...initial.transforms.values()], [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]], 'reward siblings do not inherit text-slot rotation');
  assert.equal(JSON.stringify(store.value), before, 'rendering never claims or saves a reward');
  store.value.trophies = {shelly: 1}; store.value.statistics.highestTrophies = 1;
  const ready = homeTrophyRewardBindings(assets, store);
  assert.equal(ready.selection?.progress.ready, true);
  assert.match(ready.fragments.get(HOME_TROPHY_REWARD_PATHS[1])!, /data-home-trophy-index="1"/);
  const pending = homeTrophyRewardBindings({...assets, homeTrophyReward: () => null} as unknown as NativeAssets, store);
  assert.equal(pending.selection?.progress.ready, true);
  assert.deepEqual([...pending.fragments.values()], ['', '']);
});

test('an unknown or out-of-range local peak leaves reward artwork unavailable', () => {
  const store = new ProfileStore();
  for (const peak of [null, 0x80000000, Number.NaN]) {
    store.value.statistics.highestTrophies = peak;
    const binding = homeTrophyRewardBindings(assets, store);
    assert.equal(binding.selection, null);
    assert.deepEqual([...binding.fragments.values()], ['', '']);
  }
});
