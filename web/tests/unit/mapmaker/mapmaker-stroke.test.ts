import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nativeStrokeCells } from '../../../src/platform/mapmaker/mapmaker-stroke';
import { MapArchive, MapMakerSession, mapMakerGame } from '../../../src/platform/mapmaker/mapmaker';
import type { GameData } from '../../../src/game/core/types';

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-native-placement/input-controller/stroke-oracle/native-results.json', import.meta.url), 'utf8'));
test('stroke traversal matches original mode-3 instructions including reverse and duplicate cells', () => {
  assert.equal(oracle.status, 'passed'); assert.equal(oracle.cases.length, 17);
  for (const row of oracle.cases) {
    assert.ok(row.returned && row.instructions > 0);
    if (row.blocked) continue;
    const points = [...nativeStrokeCells({ x: row.start[0], y: row.start[1] }, { x: row.target[0], y: row.target[1] })];
    assert.deepEqual(points.map(p => [p.x, p.y]), row.points);
  }
});
test('session fills skipped pointer cells and groups them into one reversible operation', () => {
  const source = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
  const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
  const game = mapMakerGame(base, source.catalogue, source.environment);
  game.specialTileModels = { SpringBoard: 'special_springBoard' };
  const storage = { getItem: () => null, setItem: () => { throw new Error('Stroke must not save'); } };
  const session = new MapMakerSession(game, source.catalogue, new MapArchive(game, source.catalogue, storage));
  session.create('Stroke'); session.tile = 'M'; const original = session.draft!.rows;
  session.beginStroke(); session.paint(2, 4); session.paint(8, 4); session.endStroke();
  assert.equal(session.draft!.rows[4].slice(2, 9), 'MMMMMMM');
  session.undo(); assert.deepEqual(session.draft!.rows, original); assert.equal(session.canUndo, false);
  session.tile = 'K'; session.beginStroke(); session.paint(2, 4);
  assert.equal(session.draft!.rows[4][2], 'K');
  assert.equal(session.paint(2, 4), false); assert.equal(session.draft!.rows[4][2], 'K', 'same-cell movement does not rotate again');
  session.endStroke(); session.beginStroke(); session.paint(2, 4); session.endStroke();
  assert.equal(session.draft!.rows[4][2], 'U', 'a separate click still advances the source cycle');
});
