import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, LessEqualDepth, Matrix4, Mesh, MeshStandardMaterial, MeshToonMaterial, Vector3 } from 'three';
import { Grid } from '../../../src/game/arena/grid';
import type { Row } from '../../../src/game/core/types';
import { buildGridTerrainBatches, disposeGridTerrainBatches, type GridTerrainTheme } from '../../../src/render/terrain/grid-terrain';

test('supplemental palette uses source models, including nonblocking clutter and rope, without generated substitutes', () => {
  const fields: Record<string, string> = { D: 'ClutterModel', N: 'FenceModel', a: 'RopeFenceModel', W: 'WaterTileModel' };
  const definitions: Row[] = Object.keys(fields).map(TileCode => ({ Name: TileCode, TileCode, BlocksMovement: TileCode === 'W' ? 'true' : 'false' }));
  const models = Object.fromEntries(Object.values(fields).map(field => [field, field + '-source']));
  const calls: string[] = [];
  const library = { prop(id: string) { calls.push(id); const group = new Group(); group.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial())); return group; } };
  const cache = new Map<string, Group>();
  const batches = buildGridTerrainBatches(new Grid(['DNaW'], definitions), { name: 'source', source: {}, models }, library, cache);
  assert.deepEqual(calls, Object.values(models));
  assert.equal(batches.length, 4);
  assert.ok(!cache.has('source:water'));
  disposeGridTerrainBatches(batches);
});

test('single-cell previews keep the full-arena grass pose at their map origin', () => {
  const definitions: Row[] = [{ TileCode: '.', BlocksMovement: 'false' }, { TileCode: 'F', IsForest: 'true' }, { TileCode: 'R', IsForest: 'true' }];
  const library = { prop() {
    const group = new Group(), mesh = new Mesh(new BoxGeometry(0.6, 1.2, 0.8), new MeshStandardMaterial());
    mesh.position.set(0.2, 0.3, -0.1); mesh.rotation.y = 0.25; group.add(mesh); return group;
  } };
  const modelSets: Record<string, string>[] = [{ Grass: 'source-grass' }, {}];
  for (const models of modelSets) for (const code of ['F', 'R']) for (const [x, y] of [[1, 0], [2, 3], [3, 2], [0, 1]]) {
    const theme = { name: 'grass-fixture', source: {}, models };
    const cache = new Map<string, Group>();
    const rows = Array.from({ length: 5 }, () => [...'.....']); rows[y][x] = code;
    const arena = buildGridTerrainBatches(new Grid(rows.map(row => row.join('')), definitions), theme, library, cache);
    const preview = buildGridTerrainBatches(new Grid([code], definitions), theme, library, cache, { x, y });
    assert.equal(arena.length, 1); assert.equal(preview.length, 1);
    const expected = new Matrix4(), actual = new Matrix4();
    arena[0].getMatrixAt(0, expected); preview[0].getMatrixAt(0, actual);
    assert.deepEqual(actual.elements, expected.elements, `${code} at (${x},${y}) uses the same map-coordinate yaw and local model transform`);
    disposeGridTerrainBatches([...arena, ...preview]);
  }
});

test('grid terrain batches preserve legacy grouping, placements, templates, shadows and disposal', () => {
  const definitions: Row[] = [
    { TileCode: 'F', IsForest: 'true', BlocksMovement: 'false' },
    { TileCode: 'R', IsForest: 'true', BlocksMovement: 'false' },
    { TileCode: 'M', IsDestructible: 'false', BlocksMovement: 'true' },
    { TileCode: 'W', IsDestructible: 'false', BlocksMovement: 'true' },
    { TileCode: 'V', IsDestructible: 'false', BlocksMovement: 'true' },
    { TileCode: 'I', Name: 'InvisibleIndestructible', BlocksMovement: 'true' },
    { TileCode: 'Y', IsDestructible: 'true', BlocksMovement: 'true' },
    { TileCode: 'C', IsDestructible: 'true', BlocksMovement: 'true' },
    { TileCode: 'T', IsDestructible: 'true', BlocksMovement: 'true' },
    { TileCode: 'B', IsDestructible: 'true', BlocksMovement: 'true' },
    { TileCode: 'Z', IsDestructible: 'false', BlocksMovement: 'true' },
    { TileCode: '.', IsDestructible: 'false', BlocksMovement: 'false' },
  ];
  const grid = new Grid(['FMWVIYCTBRZ.'], definitions);
  const theme: GridTerrainTheme = {
    name: 'theme-a',
    source: { Wall1Submesh: 'wall-submesh', Grass: 'grass-submesh', ThemedSubmesh: 'themed-submesh' },
    models: { Wall1Model: 'theme-wall', Grass: 'theme-grass', ThemedModel: 'theme-themed' },
  };
  const calls: [string, string | undefined][] = [];
  const library = { prop(id: string, submesh?: string) {
    calls.push([id, submesh]);
    const group = new Group();
    const mesh = new Mesh(new BoxGeometry(0.8, 1.2, 0.7), new MeshStandardMaterial({ color: '#abcdef' }));
    mesh.position.set(0.2, 0.3, -0.1);
    mesh.rotation.y = 0.25;
    group.add(mesh);
    return group;
  } };
  const templates = new Map<string, Group>();
  const batches = buildGridTerrainBatches(grid, theme, library, templates);

  assert.deepEqual(calls, [
    ['theme-grass', 'grass-submesh'], ['theme-wall', 'wall-submesh'],
    ['default_crate', undefined], ['theme-themed', 'themed-submesh'],
    ['default_wall1', undefined], ['theme-grass', 'grass-submesh'], ['default_wall1', undefined],
  ]);
  assert.deepEqual([...templates.keys()], ['theme-a:F', 'theme-a:M', 'theme-a:water', 'theme-a:default_crate', 'theme-a:T', 'theme-a:default_wall1', 'theme-a:R', 'theme-a:stone']);
  assert.equal(batches.length, 8);
  const byTemplateKey = (key: string) => batches.find(batch => batch.geometry === (templates.get(key)!.children[0] as Mesh).geometry)!;
  const grass = byTemplateKey('theme-a:F');
  assert.equal(grass.count, 1);
  assert.equal(grass.castShadow, true);
  assert.equal(grass.receiveShadow, true);
  const templateMesh = templates.get('theme-a:F')!.children[0] as Mesh;
  const point = new Vector3(0.5, 0, 0.5);
  const quarterTurn = (point.x * 13 + point.z * 7) % 4 * Math.PI / 2;
  const expected = new Matrix4().makeTranslation(point.x, 0, point.z)
    .multiply(new Matrix4().makeRotationY(quarterTurn))
    .multiply(templateMesh.matrixWorld);
  const actual = new Matrix4(); grass.getMatrixAt(0, actual);
  assert.ok(actual.elements.every((value, index) => Math.abs(value - expected.elements[index]) < 1e-6), 'tile placement and local model transform follow the legacy matrix formula');
  const water = byTemplateKey('theme-a:water');
  assert.equal(water.count, 2);
  assert.equal(water.castShadow, false);
  assert.equal(water.receiveShadow, true);
  assert.equal(water.renderOrder, -1, 'water follows ground and precedes default-order actors');
  const waterMaterial = water.material;
  const cachedWaterMaterial = (templates.get('theme-a:water')!.children[0] as Mesh).material;
  assert.ok(!Array.isArray(waterMaterial));
  assert.ok(!Array.isArray(cachedWaterMaterial));
  assert.equal(waterMaterial.depthTest, true);
  assert.equal(waterMaterial.depthFunc, LessEqualDepth);
  assert.equal(waterMaterial.depthWrite, false, 'water tests against ground depth without replacing it');
  assert.equal(cachedWaterMaterial.depthWrite, true, 'water pass state is isolated from cached source material');
  const stone = byTemplateKey('theme-a:stone');
  assert.equal(stone.castShadow, true);
  assert.equal(stone.renderOrder, 0);
  assert.ok(stone.material instanceof MeshToonMaterial);
  assert.equal((stone.material as MeshToonMaterial).color.getHexString(), '71799b');
  assert.equal((templates.get('theme-a:water')!.children[0] as Mesh).position.y, -0.02);
  assert.deepEqual(((templates.get('theme-a:water')!.children[0] as Mesh).geometry as BoxGeometry).parameters, { width: 1, height: 0.08, depth: 1, widthSegments: 1, heightSegments: 1, depthSegments: 1 });

  const again = buildGridTerrainBatches(grid, theme, library, templates);
  assert.equal(calls.length, 7);
  const disposals = [...batches, ...again].map(batch => {
    let count = 0; batch.addEventListener('dispose', () => count++);
    return () => count;
  });
  const cachedWaterGeometry = (templates.get('theme-a:water')!.children[0] as Mesh).geometry;
  let templateGeometryDisposals = 0;
  cachedWaterGeometry.addEventListener('dispose', () => templateGeometryDisposals++);
  let waterPassMaterialDisposals = 0;
  waterMaterial.addEventListener('dispose', () => waterPassMaterialDisposals++);
  disposeGridTerrainBatches([...batches, ...again]);
  assert.deepEqual(disposals.map(count => count()), Array(16).fill(1));
  assert.equal(templateGeometryDisposals, 0, 'disposing batches must not dispose cached template resources');
  assert.equal(waterPassMaterialDisposals, 1, 'the isolated water pass material is released once');
});
