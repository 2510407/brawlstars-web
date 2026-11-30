import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gridTileDefinitions } from '../../../src/game/arena/grid-tile-definitions';
import { decodeTileByte } from '../../../src/game/arena/tile-decoder';
import type { GameData } from '../../../src/game/core/types';
import { setMapDraftTile } from '../../../src/platform/mapmaker/map-draft';
import { MapArchive, MapMakerSession, mapMakerGame, type MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';
import { nativePlacementTransform, type NativePlacementMode } from '../../../src/platform/mapmaker/mapmaker-placement';

const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const catalogue = published.catalogue as MapMakerCatalogue;
const game = mapMakerGame(JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData, catalogue, published.environment);
const springGame: GameData = { ...game, specialTileModels: { SpringBoard: 'special_springBoard' } };
const storage = { getItem: () => null, setItem: () => { throw new Error('Type 74 checks must not write storage'); } };

function openSession(source: GameData = game) {
  const editor = new MapMakerSession(source, catalogue, new MapArchive(source, catalogue, storage));
  editor.create('Type74');
  return editor;
}

function acceptedPoints(width: number, height: number, x: number, y: number, mode: NativePlacementMode, footprint2 = false) {
  const points = [];
  for (let branch = 0; branch < 4; branch++) {
    const point = nativePlacementTransform({ mode, branch, width, height, x, y, footprint2, specialSelected: false });
    if (point.accepted) points.push(point);
  }
  return points;
}

test('ordinary decoder leaves byte 74 to the catalogue row InvisibleIndestructible', () => {
  assert.equal('J'.charCodeAt(0), 74);
  assert.deepEqual(decodeTileByte(74), { status: 'unresolved', reason: 'requires-catalogue', inputByte: 74 });
  assert.deepEqual(decodeTileByte('I'.charCodeAt(0)), { status: 'unresolved', reason: 'requires-catalogue', inputByte: 73 });
  assert.equal(game.tiles.find(row => row.TileCode === 'J')?.Name, 'InvisibleIndestructible');
  assert.equal(catalogue.tiles.find(row => row.TileCode === 'J')?.Name, 'InvisibleIndestructible');
  assert.equal(gridTileDefinitions(game.tiles).get('J')?.Name, 'InvisibleIndestructible');
  assert.equal(gridTileDefinitions(catalogue.tiles).get('J')?.Name, 'InvisibleIndestructible');
  assert.equal(gridTileDefinitions(game.tiles).get('I')?.Name, 'Indestructible');
});

test('direct paint and erase at J leave it while other mirror branches still change', () => {
  const untouched = JSON.stringify(game);
  const editor = openSession();
  const width = editor.draft!.rows[0].length, height = editor.draft!.rows.length;
  const target = { x: 18, y: 4 };
  const points = acceptedPoints(width, height, target.x, target.y, 4);
  assert.equal(points.length, 4);
  assert.deepEqual(points[0], { accepted: true, x: target.x, y: target.y });
  editor.draft = setMapDraftTile(game, editor.draft!, target.x, target.y, 'J');
  const guarded = [...editor.draft.rows];

  editor.placementMode = 0;
  for (const tile of ['M', '.'] as const) {
    editor.tile = tile;
    editor.beginStroke();
    assert.equal(editor.paint(target.x, target.y), false, tile);
    editor.endStroke();
  }
  assert.deepEqual(editor.draft!.rows, guarded);
  assert.equal(editor.canUndo, false);

  editor.placementMode = 4;
  editor.tile = 'M';
  editor.beginStroke();
  assert.equal(editor.paint(target.x, target.y), true);
  editor.endStroke();
  for (const point of points) assert.equal(editor.draft!.rows[point.y][point.x], point.x === target.x && point.y === target.y ? 'J' : 'M');

  editor.tile = '.';
  editor.beginStroke();
  assert.equal(editor.paint(target.x, target.y), true);
  editor.endStroke();
  for (const point of points) assert.equal(editor.draft!.rows[point.y][point.x], point.x === target.x && point.y === target.y ? 'J' : '.');
  editor.undo();
  for (const point of points) assert.equal(editor.draft!.rows[point.y][point.x], point.x === target.x && point.y === target.y ? 'J' : 'M');
  editor.undo();
  assert.deepEqual(editor.draft!.rows, guarded);
  assert.equal(editor.canUndo, false);
  assert.equal(JSON.stringify(game), untouched);
});

test('pickup leaves J in place, nulls its slot, and still lifts another mirror branch', () => {
  const editor = openSession();
  const width = editor.draft!.rows[0].length, height = editor.draft!.rows.length;
  const target = { x: 18, y: 4 };
  const points = acceptedPoints(width, height, target.x, target.y, 4);
  const mirror = points[1];
  editor.placementMode = 4;
  editor.tile = 'M';
  editor.draft = setMapDraftTile(game, editor.draft!, target.x, target.y, 'J');
  assert.equal(editor.beginObjectMove(target.x, target.y), false);
  assert.equal(editor.movingObject, false);
  assert.equal(editor.draft!.rows[target.y][target.x], 'J');
  assert.equal(editor.canUndo, false);

  editor.draft = setMapDraftTile(game, editor.draft!, mirror.x, mirror.y, 'M');
  const before = editor.draft;
  assert.equal(editor.beginObjectMove(target.x, target.y), true);
  assert.equal(editor.initialObjectMovePreview()[0], null);
  assert.deepEqual(editor.initialObjectMovePreview()[1], { x: mirror.x, y: mirror.y, code: 'M', size: 1, cell96: -1 });
  assert.equal(editor.initialObjectMovePreview()[2], null);
  assert.equal(editor.initialObjectMovePreview()[3], null);
  assert.equal(editor.draft!.rows[target.y][target.x], 'J');
  assert.equal(editor.draft!.rows[mirror.y][mirror.x], '.');
  assert.equal(editor.canUndo, false);

  const dropped = editor.dropObjectMove(mirror.x, mirror.y);
  assert.deepEqual(dropped?.calls.map(call => [call.direction, call.x, call.y, call.id, call.a6, call.accepted]), [
    [1, target.x, target.y, 'M', 1, false],
    [1, mirror.x, mirror.y, 'M', 0, true],
  ]);
  assert.equal(dropped?.directions[1].disposition, 'restored');
  assert.equal(editor.draft, before);
  assert.equal(editor.movingObject, false);
  assert.equal(editor.canUndo, false);
});

test('type 74 refusal is the target anchor; a companion J and Indestructible I stay on the normal write path', () => {
  const editor = openSession(springGame);
  assert.ok(editor.palette.some(row => row.Name === 'SpringBoard' && row.TileCode === 'K'));
  editor.placementMode = 0;
  editor.tile = 'K';
  editor.draft = setMapDraftTile(springGame, editor.draft!, 2, 4, 'J');
  editor.draft = setMapDraftTile(springGame, editor.draft!, 3, 4, 'M');
  editor.beginStroke();
  assert.equal(editor.paint(2, 4), false);
  editor.endStroke();
  assert.equal(editor.draft!.rows[4][2], 'J');
  assert.equal(editor.draft!.rows[4][3], 'M');
  assert.equal(editor.canUndo, false);

  const placed = openSession(springGame);
  placed.placementMode = 0;
  placed.tile = 'K';
  placed.draft = setMapDraftTile(springGame, placed.draft!, 3, 4, 'J');
  placed.draft = setMapDraftTile(springGame, placed.draft!, 8, 8, 'J');
  placed.beginStroke();
  assert.equal(placed.paint(2, 4), true);
  placed.endStroke();
  assert.equal(placed.draft!.rows[4][2], 'K');
  assert.equal(placed.draft!.rows[4][3], '.');
  assert.equal(placed.draft!.rows[5][2], '.');
  assert.equal(placed.draft!.rows[5][3], '.');
  assert.equal(placed.draft!.rows[8][8], 'J');

  const ordinary = openSession();
  ordinary.tile = 'M';
  ordinary.draft = setMapDraftTile(game, ordinary.draft!, 2, 4, 'I');
  const indestructible = ordinary.draft;
  ordinary.beginStroke();
  assert.equal(ordinary.paint(2, 4), true);
  ordinary.endStroke();
  assert.equal(ordinary.draft!.rows[4][2], 'M');
  ordinary.undo();
  assert.equal(ordinary.draft, indestructible);
  assert.equal(ordinary.beginObjectMove(2, 4), true);
  assert.deepEqual(ordinary.initialObjectMovePreview()[0], { x: 2, y: 4, code: 'I', size: 1, cell96: -1 });
  assert.equal(ordinary.draft!.rows[4][2], '.');
  assert.equal(ordinary.cancelObjectMove(), true);
  assert.equal(ordinary.draft, indestructible);
});
