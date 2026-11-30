import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { springPlacementCodes, springPlacementStates } from '../../../src/platform/mapmaker/mapmaker-spring-placement';
import { MapArchive, MapMakerSession, mapMakerGame } from '../../../src/platform/mapmaker/mapmaker';
import { nativePlacementTransform } from '../../../src/platform/mapmaker/mapmaker-placement';
import type { GameData } from '../../../src/game/core/types';

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-native-placement/spring-placement-oracle/native-results.json', import.meta.url), 'utf8'));
test('SpringBoard branch states agree with original controller execution', () => {
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.cases.length, 23);
  for (const row of oracle.cases) {
    assert.ok(row.instructions > 0 && row.returned);
    if (row.input.x < 0 || row.input.x >= 32) continue;
    const states = springPlacementStates(row.input.cell96);
    for (const write of row.writes) assert.equal(states[write.branch], write.cell96);
  }
});
test('session paints and cycles SpringBoard states across all mirror modes with undo', () => {
  const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
  const game = mapMakerGame(JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData, published.catalogue, published.environment);
  game.specialTileModels = { SpringBoard: 'special_springBoard' };
  const storage = { getItem: () => null, setItem: () => { throw new Error('Paint must not save'); } };
  for (const mode of [0, 1, 2, 3, 4] as const) {
    const session = new MapMakerSession(game, published.catalogue, new MapArchive(game, published.catalogue, storage));
    session.create('Spring'); session.tile = 'K'; session.placementMode = mode;
    assert.ok(session.palette.some(row => row.Name === 'SpringBoard' && row.TileCode === 'K'));
    const original = session.draft!.rows, width = original[0].length, height = original.length;
    session.beginStroke(); assert.equal(session.paint(2, 4), true); session.endStroke();
    for (let branch = 0; branch < 4; branch++) {
      const point = nativePlacementTransform({ mode, branch, width, height, x: 2, y: 4, footprint2: true, specialSelected: false });
      if (!point.accepted) continue;
      assert.equal(session.draft!.rows[point.y][point.x], ['K', 'K', 'L', 'L'][branch]);
      assert.equal(session.draft!.rows[point.y+1][point.x+1], '.');
    }
    session.paint(2, 4); assert.equal(session.draft!.rows[4][2], 'U');
    session.undo(); assert.equal(session.draft!.rows[4][2], 'K');
    session.undo(); assert.deepEqual(session.draft!.rows, original);
  }
});
test('first placement and repeated clicks retain measured byte encodings and mirror branches', () => {
  assert.deepEqual(springPlacementCodes('.'), ['K', 'K', 'L', 'L']);
  assert.deepEqual(springPlacementCodes('K'), ['U', 'Z', 'P', 'O']);
  let code = '.';
  const cycle = Array.from({ length: 9 }, () => code = springPlacementCodes(code)[0]);
  assert.deepEqual(cycle, ['K', 'U', 'H', 'P', 'L', 'O', 'G', 'Z', 'K']);
  assert.throws(() => springPlacementStates(0.5), RangeError);
});
