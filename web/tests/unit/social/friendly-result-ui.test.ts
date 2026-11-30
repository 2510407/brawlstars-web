import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { Match } from '../../../src/game/core/match';
import type { GameData, MatchResult } from '../../../src/game/core/types';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeState } from '../../../src/ui/core/native';
import type { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeResults, type ResultStage } from '../../../src/ui/combat/native-results';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/results/ui.json', import.meta.url), 'utf8'));
const scene = new NativeUI(data);
const game = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const arena = game.maps.find(map => map.GameModeVariation === 'GemGrab')!;
const match = new Match(game, arena, 'shelly', 'Normal', 1729, 'Friendly player', false);
const player = match.fighters[0];
const store = new ProfileStore();
store.value.trophies.shelly = 42;
const viewportProperties = ['innerWidth', 'innerHeight'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1280 });
Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 720 });
after(() => {
  for (const [key, descriptor] of viewportProperties) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

function render(ranked: boolean, stage: ResultStage, stats = false) {
  let state: NativeState | undefined;
  const assets = {
    results: scene,
    texts: {
      TID_BATTLE_END_TITLE_VICTORY: 'VICTORY',
      TID_BATTLE_END_TITLE_DEFEAT: 'DEFEAT',
      TID_BATTLE_END_TITLE_DRAW: 'DRAW',
      TID_BATTLE_END_PLAY_AGAIN: 'PLAY AGAIN',
      TID_BATTLE_END_PROCEED: 'CONTINUE',
      TID_BATTLE_END_RETURN_HOME: 'RETURN HOME'
    },
    state: (_native: NativeUI, name: string) => {
      const created: NativeState = { hidden: new Set(), frames: new Map(), text: new Map(), actions: new Map(), images: new Map(), transforms: new Map(), loops: new Map() };
      if (name === 'battle_end_center') state = created;
      return created;
    }
  } as unknown as NativeAssets;
  const result: MatchResult = { victory: true, rank: 1, kills: 3, trophyChange: 8, duration: 90, mode: 'GemGrab', team: 0, ranked };
  const layout = nativeResults(assets, store, result, match.fighters, stage, stats);
  return { markup: layout.content, state: state! };
}

test('unranked native result screens hide progression while keeping result chrome, title, combatants, and stats', () => {
  for (const stage of ['team', 'player'] as const) {
    const { markup, state } = render(false, stage, true);
    assert.ok(markup.includes('data-native-path="battle_end_top_left/result_container/result/victory_txt"'));
    assert.ok(markup.includes('data-action="result-proceed"') || markup.includes('data-action="lobby"'));
    assert.ok(markup.includes('data-native-path="battle_end_center/brawler_containers_ph/member_3/hero_size"'), 'the player combatant slot remains');
    assert.equal(state.text!.get('battle_end_center/info_cards_ph/member_3/stat_kills/amount_txt'), String(player.kills));
    assert.equal(state.text!.get('battle_end_center/info_cards_ph/member_3/stat_extra/amount_txt'), String(Math.round(player.damageDealt)));
    assert.ok(!state.hidden!.has('battle_end_center/info_cards_ph/member_3/stat_kills/amount_txt'));
    assert.ok(!markup.includes('data-native-path="battle_end_top_left/result_container/result/progress_txt"'), 'trophy delta is absent');
    assert.ok(!markup.includes('data-native-path="battle_end_center/info_cards_ph/member_3/score_container"'), 'player trophy score card is absent');
    assert.ok(state.hidden!.has('battle_end_center/info_cards_ph/member_3/score_container'), 'the player score subtree is hidden');
    assert.ok(state.hidden!.has('battle_end_player_top_left/rank_trophies'), 'the current brawler trophy panel is hidden');
    assert.ok(!state.text!.has('battle_end_player_top_left/rank_trophies/progress_txt'));
  }
});

test('ranked native result screens retain trophy delta and score progression', () => {
  const { markup, state } = render(true, 'team');
  assert.ok(markup.includes('data-native-path="battle_end_top_left/result_container/result/progress_txt"'));
  assert.ok(!state.hidden!.has('battle_end_center/info_cards_ph/member_3/score_container'));
  assert.equal(state.text!.get('battle_end_center/info_cards_ph/member_3/score_container/progress_txt'), '42');
  assert.ok(!state.hidden!.has('battle_end_player_top_left/rank_trophies'));
  const personal = render(true, 'player');
  assert.equal(personal.state.text!.get('battle_end_player_top_left/rank_trophies/progress_txt'), '42');
  assert.ok(!personal.state.hidden!.has('battle_end_player_top_left/rank_trophies'));
});
