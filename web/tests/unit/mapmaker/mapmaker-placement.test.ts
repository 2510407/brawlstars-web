import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MAPMAKER_PLACEMENT_SOURCE, nativePlacementNextMode, nativePlacementTransform } from '../../../src/platform/mapmaker/mapmaker-placement';
import { MapArchive, MapMakerSession, mapMakerGame, type MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';
import type { GameData } from '../../../src/game/core/types';

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-native-placement/oracle/native-fixtures.json', import.meta.url), 'utf8'));

test('placement transform preserves every native return and coordinate mutation', () => {
  assert.equal(oracle.binarySha256, MAPMAKER_PLACEMENT_SOURCE.elfSha256);
  assert.equal(oracle.functions['0xc9f02c'].sha256, MAPMAKER_PLACEMENT_SOURCE.transformSha256);
  assert.equal(oracle.nativeCodePatched, false);
  assert.ok(oracle.mirrorCases.length >= 380, 'includes packaged odd/even template dimensions and raw edge cases');
  for (const item of oracle.mirrorCases) {
    const input = item.input;
    const result = nativePlacementTransform({
      mode: input.mode, branch: input.branch, width: input.width ?? oracle.typedFixtures.grid.defaultDimensions[0],
      height: input.height ?? oracle.typedFixtures.grid.defaultDimensions[1], x: input.x, y: input.y,
      footprint2: input.a5, specialSelected: !!input.selectedSpecial,
    });
    assert.deepEqual(result, { accepted: item.returnBool, x: item.outputXY[0], y: item.outputXY[1] }, item.id);
  }
});

test('placement mode cycle preserves the native signed state behavior', () => {
  for (const item of oracle.modeCycle) assert.equal(nativePlacementNextMode(item.startRaw), item.afterNext);
  let mode = 0;
  const cycle = [];
  for (let index = 0; index < 5; index++) { mode = nativePlacementNextMode(mode); cycle.push(mode); }
  assert.deepEqual(cycle, [1, 2, 3, 4, 0]);
});

const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
const catalogue = published.catalogue as MapMakerCatalogue;
const game = mapMakerGame(JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData, catalogue, published.environment);
const storage = { getItem: () => null, setItem: () => { throw new Error('Painting must not write storage'); } };

test('all five modes paint their complete cell sets with one undo and redo, including the even Showdown template', () => {
  const untouched = JSON.stringify(game);
  for (const environment of catalogue.environments) {
    for (let mode = 0; mode < 5; mode++) {
      const session = new MapMakerSession(game, catalogue, new MapArchive(game, catalogue, storage));
      session.selectEnvironment(environment.key); session.create('Mirror');
      const original = [...session.draft!.rows], width = original[0].length, height = original.length;
      for (let index = 0; index < mode; index++) session.cyclePlacementMode();
      assert.equal(session.placementMode, mode); assert.equal(session.canUndo, false);
      const x = 2, y = 4;
      const points = [[x, y]];
      if (mode === 1 || mode === 4) points.push([width - 1 - x, y]);
      if (mode === 2 || mode === 4) points.push([x, height - 1 - y]);
      if (mode === 3 || mode === 4) points.push([width - 1 - x, height - 1 - y]);
      const expected = [...original];
      for (const [px, py] of points) {
        assert.doesNotMatch(original[py][px], /\d/, 'chosen source cells are paintable');
        expected[py] = expected[py].slice(0, px) + 'M' + expected[py].slice(px + 1);
      }
      session.tile = 'M'; session.beginStroke(); assert.equal(session.paint(x, y), true); session.endStroke();
      assert.deepEqual(session.draft!.rows, expected, `${environment.key} mode ${mode}`);
      session.undo(); assert.deepEqual(session.draft!.rows, original); assert.equal(session.canUndo, false);
      session.redo(); assert.deepEqual(session.draft!.rows, expected); assert.equal(session.canRedo, false);
      const stable = session.draft;
      assert.equal(session.paint(x, y), false); assert.strictEqual(session.draft, stable, 'idempotent paint does not publish a snapshot');
      session.tile = '?'; assert.throws(() => session.paint(x, y), /paintable code/);
      assert.strictEqual(session.draft, stable, 'validation failure cannot publish a partial set');
      assert.throws(() => session.paint(-1, y), /outside/); assert.throws(() => session.paint(x + 0.5, y), /safe integers/);
    }
  }
  assert.equal(JSON.stringify(game), untouched);
});

test('mirrored strokes retain source spawn cells and group multiple pointer samples', () => {
  const session = new MapMakerSession(game, catalogue, new MapArchive(game, catalogue, storage));
  session.create('Stroke'); session.placementMode = 4; session.tile = 'M';
  const original = [...session.draft!.rows];
  session.beginStroke(); session.paint(2, 4); session.paint(3, 4); session.endStroke();
  const painted = [...session.draft!.rows];
  for (let y = 0; y < original.length; y++) for (let x = 0; x < original[y].length; x++) {
    if (/\d/.test(original[y][x])) assert.equal(painted[y][x], original[y][x]);
  }
  session.undo(); assert.deepEqual(session.draft!.rows, original); assert.equal(session.canUndo, false);
  session.redo(); assert.deepEqual(session.draft!.rows, painted);
});

test('palette omits duplicate wall2 definitions and resets the brush on a new editor', () => {
  const before = JSON.stringify(game);
  const session = new MapMakerSession(game, catalogue, new MapArchive(game, catalogue, storage));
  for (const environment of catalogue.environments) {
    session.selectEnvironment(environment.key); session.tile = 'X'; session.create('Palette');
    assert.equal(session.tile, '.');
    const hasWall2 = session.palette.some(tile => tile.TileCode === 'X');
    assert.equal(hasWall2, environment.theme === 'Mine' || environment.theme === 'Grassfield', environment.theme);
    assert.equal(session.palette.length, hasWall2 ? 13 : 12);
  }
  const altered = structuredClone(game);
  const defaultTheme = altered.themes.find(theme => theme.source.Name === 'Default')!.source;
  const variant = new MapMakerSession(altered, catalogue, new MapArchive(altered, catalogue, storage));
  variant.selectEnvironment(catalogue.environments.find(environment => environment.theme === 'Default')!.key);
  assert.equal(variant.palette.some(tile => tile.TileCode === 'X'), false);
  defaultTheme.Wall2Submesh = 'synthetic-distinct-submesh';
  assert.equal(variant.palette.some(tile => tile.TileCode === 'X'), true, 'submesh difference alone admits wall2');
  defaultTheme.Wall2Submesh = defaultTheme.Wall1Submesh;
  defaultTheme.Wall2Model = 'synthetic-distinct-model';
  assert.equal(variant.palette.some(tile => tile.TileCode === 'X'), true, 'model difference alone admits wall2');
  Reflect.deleteProperty(defaultTheme, 'Wall2Model');
  assert.throws(() => variant.palette, /source field is unavailable: Wall2Model/);
  assert.equal(JSON.stringify(game), before);
});
