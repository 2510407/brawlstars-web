import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial } from 'three';
import { readFileSync } from 'node:fs';
import { Grid } from '../../../src/game/arena/grid';
import { buildGridTerrainBatches, disposeGridTerrainBatches } from '../../../src/render/terrain/grid-terrain';
import { specialPaintRows, specialRenderModels } from '../../../src/platform/mapmaker/mapmaker-special-tiles';
import type { GameData } from '../../../src/game/core/types';

const game = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
test('special models retain source mesh/material and two-cell occupancy without a terrain fallback', () => {
  const geometry = new BoxGeometry(0.7, 0.1, 0.7), material = new MeshBasicMaterial({ transparent: true });
  const mesh = new Mesh(geometry, material); mesh.castShadow = false;
  const calls: string[] = [], templates = new Map<string, Group>();
  const library = { prop(id: string) {
    calls.push(id); const root = new Group(); root.add(mesh.clone());
    if (id === 'special_healing') { const active = mesh.clone(); active.name = 'healing_tile_active'; root.add(active); }
    return root;
  } };
  const theme = { name: 'Fixture', source: {}, models: {}, specialModels: { Teleport1: 'special_tp1', Healing: 'special_healing' } };
  const grid = new Grid(['c.y'], game.tiles);
  const batches = buildGridTerrainBatches(grid, theme, library, templates);
  assert.deepEqual(calls, ['special_tp1', 'special_healing']);
  assert.equal(batches.length, 2);
  assert.equal(templates.get('Fixture:@special/2/special_healing')!.getObjectByName('healing_tile_active')!.visible, false, 'native initial Healing pose excludes its active submesh');
  const matrix = new Matrix4();
  for (const [index, batch] of batches.entries()) {
    batch.getMatrixAt(0, matrix);
    assert.equal(matrix.elements[0], 2);
    assert.equal(matrix.elements[12], index ? 3 : 1);
    assert.equal(matrix.elements[14], 1);
    assert.equal(batch.geometry, geometry); assert.equal(batch.material, material);
    assert.equal(batch.castShadow, false, 'transparent special plane keeps its source shadow policy');
  }
  disposeGridTerrainBatches(batches);
  const repeat = buildGridTerrainBatches(grid, theme, library, templates);
  assert.equal(calls.length, 2, 'cached templates are reused');
  disposeGridTerrainBatches(repeat); geometry.dispose(); material.dispose();
});
test('encoded SpringBoard bytes use the catalogue model with per-instance source rotations', () => {
  const models = { special_springBoard: '/assets/native/mapmaker_specials/models/spring_renamed_board.glb' };
  const specialModels = specialRenderModels(game.tiles, models, {});
  assert.deepEqual(specialModels, { SpringBoard: 'special_springBoard' });
  assert.throws(() => specialRenderModels(game.tiles, {}, {}), /binding changed/);
  const geometry = new BoxGeometry(0.8, 0.2, 0.3), material = new MeshBasicMaterial();
  let calls = 0;
  const library = { prop(id: string) { assert.equal(id, 'special_springBoard'); calls++; const root = new Group(); root.add(new Mesh(geometry, material)); return root; } };
  const batches = buildGridTerrainBatches(new Grid(['K.U.H.P.L.O.G.Z'], game.tiles), { name: 'Fixture', source: {}, models: {}, specialModels }, library, new Map());
  assert.equal(calls, 1, 'orientations share the source model template');
  assert.equal(batches.length, 1);
  assert.equal(batches[0].count, 8);
  for (const [index, angle] of [0, 0, -90, -90, -180, -180, -270, -270].entries()) {
    const actual = new Matrix4(); batches[0].getMatrixAt(index, actual);
    const expected = new Matrix4().makeTranslation(index * 2 + 1, -0.1, 1)
      .multiply(new Matrix4().makeRotationY(angle * Math.PI / 180))
      .multiply(new Matrix4().makeScale(2, 2, 2));
    for (let n = 0; n < 16; n++) assert.ok(Math.abs(actual.elements[n] - expected.elements[n]) < 1e-6, `orientation ${index}, matrix ${n}`);
  }
  disposeGridTerrainBatches(batches); geometry.dispose(); material.dispose();
});
test('special palette codes require prepared models and preserve source catalogue rows', () => {
  const before = JSON.stringify(game.tiles);
  assert.deepEqual(specialPaintRows(game.tiles, undefined), []);
  const models = Object.fromEntries(['Teleport1', 'Teleport2', 'Teleport3', 'Teleport4', 'Healing', 'SiegeBolt', 'SpawnPoint1'].map(name => [name, `special_${name}`]));
  const rows = specialPaintRows(game.tiles, models);
  assert.deepEqual(rows.map(row => row.TileCode), ['c', 'd', 'e', 'f', 'y']);
  assert.ok(rows.every(row => row.SourceTileCode === '.'));
  assert.equal(JSON.stringify(game.tiles), before);
});
