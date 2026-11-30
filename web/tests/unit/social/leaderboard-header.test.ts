import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { leaderboardHeaderState, LEADERBOARD_HEADER } from '../../../src/ui/social/leaderboard-header';

const native = new NativeUI(JSON.parse(readFileSync(new URL('../../../../research/native/leaderboards-assets/native/leaderboards/ui.json', import.meta.url), 'utf8')));
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));

test('leaderboard header uses its own source title/tabs and native active labels', () => {
  for (const group of ['prestige', 'legacy'] as const) {
    const state = leaderboardHeaderState(native, texts, 1024, group);
    assert.equal(state.text!.get(`${LEADERBOARD_HEADER.root}/title_txt`), texts.TID_LEADERBOARD_TITLE);
    assert.equal(state.frames!.get(`${LEADERBOARD_HEADER.root}/tabs/button_trophies`), group === 'prestige' ? 'active' : 'inactive');
    assert.equal(state.frames!.get(`${LEADERBOARD_HEADER.root}/tabs/button_leagues`), group === 'legacy' ? 'active' : 'inactive');
    const svg = native.render(1024, 576, [{ name: LEADERBOARD_HEADER.root, x: 512, y: 0 }], state);
    assert.ok(svg.includes(texts.TID_LEADERBOARD_TAB_PRESTIGE));
    assert.ok(svg.includes(texts.TID_LEADERBOARD_TAB_LEGACY_ALL_TIME_HIGH));
    assert.equal(svg.includes('data-native-path="leaderboards_screen_header/tabs/button_leagues/icon_lock"'), false);
    assert.equal(svg.includes('data-native-path="leaderboards_screen_header/tabs/button_trophies/notification"'), false);
    assert.ok(svg.includes('data-action="leaderboards:back"'));
  }
});

test('leaderboard header retains authored edge matrices and rejects missing localization/source', () => {
  const state = leaderboardHeaderState(native, texts, 1247, 'prestige');
  assert.deepEqual(state.transforms!.get(`${LEADERBOARD_HEADER.root}/button_back`)!.slice(4), [-623, 3]);
  assert.deepEqual(state.transforms!.get(`${LEADERBOARD_HEADER.root}/button_home`)!.slice(4), [623, -1]);
  assert.throws(() => leaderboardHeaderState(native, {}, 1024, 'prestige'), /title is missing/);
});
