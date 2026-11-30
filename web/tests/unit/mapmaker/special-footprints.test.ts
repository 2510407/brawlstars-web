import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { GameData } from '../../../src/game/core/types';
import { createMapDraft, restoreMapDraft, setMapDraftTile } from '../../../src/platform/mapmaker/map-draft';

const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const game: GameData = { ...base, maps: [{ Name: 'FootprintFixture', Map: 'FootprintFixture', displayName: 'Synthetic footprint map', LocationTheme: 'Default', GameModeVariation: 'GemGrab', rows: ['......', '......', '......', '......', '.....1', '......'] }] };
test('native-style special anchors reserve Open companions and replace complete intersecting owners', () => {
  let draft = createMapDraft(game, 'FootprintFixture');
  draft = setMapDraftTile(game, draft, 1, 1, 'c');
  assert.equal(draft.rows[1].slice(1, 3), 'c.');
  assert.equal(draft.rows[2].slice(1, 3), '..');
  draft = setMapDraftTile(game, draft, 2, 2, 'y');
  assert.equal(draft.rows[1][1], '.', 'overlap clears previous anchor');
  assert.equal(draft.rows[2][2], 'y');
  draft = setMapDraftTile(game, draft, 3, 3, 'M');
  assert.equal(draft.rows[2][2], '.', 'writing in the companion clears its owner');
  assert.equal(draft.rows[3][3], 'M');
});
test('erasing a companion clears the whole object; saved row anchors restore without extra invented keys', () => {
  let draft = setMapDraftTile(game, createMapDraft(game, 'FootprintFixture'), 1, 1, 'f');
  draft = restoreMapDraft(game, 'FootprintFixture', JSON.parse(JSON.stringify(draft.rows)));
  draft = setMapDraftTile(game, draft, 2, 1, '.');
  assert.deepEqual(draft.rows, game.maps[0].rows);
});
test('special footprints reject edges, overlapping serialized anchors and source spawns atomically', () => {
  const draft = createMapDraft(game, 'FootprintFixture');
  assert.throws(() => setMapDraftTile(game, draft, 5, 0, 'c'), /footprint/);
  assert.throws(() => setMapDraftTile(game, draft, 4, 3, 'd'), /spawn/);
  const invalid = [...draft.rows]; invalid[1] = '.cd...';
  assert.throws(() => restoreMapDraft(game, 'FootprintFixture', invalid), /footprint/);
  assert.deepEqual(draft.rows, game.maps[0].rows);
});
