import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native';
import { prepareHomeTrophyRewardCatalogue, selectHomeTrophyRewards } from '../../../src/ui/lobby/home-trophy-reward-selection';
import { bindHomeTrophyBar } from '../../../src/ui/lobby/home-trophy-bar-binding';

const read = (name: string) => JSON.parse(readFileSync(new URL('../public/assets/native/' + name, new URL("../../", import.meta.url)), 'utf8'));
const graph = read('ui.json') as NativeData, native = new NativeUI(graph);
const catalogue = prepareHomeTrophyRewardCatalogue(read('home_trophy_rewards/data.json'));
const bar = 'mainscreen_hud_top_left/button_trophy_road/trophy_container/progress_bar';

test('home bar uses the actual100-frame source track and previous world-row threshold', () => {
  const before = JSON.stringify(graph), store = new ProfileStore();
  store.value.progression = undefined;
  assert.equal(graph.clips[28910].frames.length, 100);
  for (const [total, peak, expected] of [[0,0,0], [5,5,44], [13,13,59], [25,25,50], [10,10,0], [25,40,0]]) {
    const selection = selectHomeTrophyRewards(catalogue, {total, peak, pendingDelta: 0, progression: store.value.progression});
    const state: NativeState = {};
    bindHomeTrophyBar(native, catalogue, selection, state);
    assert.equal(state.frames!.get(bar), expected, `${total} trophies / peak${peak}`);
    assert.ok(state.hidden!.has(bar + '/bar_highlight_01'));
    assert.ok(state.hidden!.has(bar + '/bar_highlight_02'));
    assert.ok(!state.hidden!.has(bar), 'the source track remains present');
    assert.ok(!state.hidden!.has(bar + '/bar'), 'an unestablished lookup never creates a visibility policy');
  }
  const maximum = catalogue.progressRows.at(-1)!.threshold;
  const endState: NativeState = {};
  bindHomeTrophyBar(native, catalogue, selectHomeTrophyRewards(catalogue, {total: maximum, peak: maximum, pendingDelta: 0, progression: undefined}), endState);
  assert.equal(endState.frames!.get(bar), 99, 'The end-of-table fallback fills the last source frame');
  assert.equal(JSON.stringify(graph), before);
});

test('missing home state leaves the source default frame without synthesizing milestones', () => {
  const state: NativeState = {};
  bindHomeTrophyBar(native, null, null, state);
  assert.equal(state.frames!.get(bar), 0);
  assert.equal(state.frames!.size, 1);
});
