import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { nativeWaterTileCase, waterTilePose } from '../../../src/render/terrain/water-tile';
import { Group, Mesh, PlaneGeometry, MeshBasicMaterial } from 'three';
import { Grid } from '../../../src/game/arena/grid';
import { buildGridTerrainBatches, disposeGridTerrainBatches } from '../../../src/render/terrain/grid-terrain';
import table from '../../../src/render/terrain/water-tile-cases.json';

const oracleBytes = readFileSync(new URL('../../../../research/native/water-tiles-current/selector-oracle.json', import.meta.url));
const oracle = JSON.parse(oracleBytes.toString());
test('water poses match all 256 target ARM64 replay cases', () => {
  assert.equal(createHash('sha256').update(oracleBytes).digest('hex'), table.oracleSha256);
  assert.equal(oracle.elfSha256, table.elfSha256);
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.cases.length, 256);
  for (const row of oracle.cases) {
    assert.deepEqual(nativeWaterTileCase(row.mask), { submesh: row.submesh, angleDegrees: row.angleDegrees });
  }
  for (const value of [-1, 256, 0.5, NaN]) assert.throws(() => nativeWaterTileCase(value));
});

test('water neighbors compare TileData identity and use Island outside map', () => {
  const definitions = new Map([['W', {Name:'Water'}], ['V', {Name:'DeepWater'}], ['w', {Name:'Water'}], ['.', {Name:'Ground'}]]);
  const grid = {width:3,height:3,definitions,cells:['.W.','wWV','.W.'].map(row=>[...row])};
  assert.equal(waterTilePose(grid,1,1,false).mask,128|32|2);
  const single={width:1,height:1,definitions,cells:[['W']]};
  assert.equal(waterTilePose(single,0,0,false).mask,0);
  assert.equal(waterTilePose(single,0,0,true).mask,255);
  assert.throws(()=>waterTilePose(single,1,0,false));
  assert.throws(()=>waterTilePose({...single,cells:[['?']]},0,0,false));
});


test('water batch requests exact native submesh without size or origin normalization', () => {
  const calls: unknown[][]=[];
  const library={prop(...args: [string,string?,boolean?,boolean?]) {
    calls.push(args); const root=new Group();
    const mesh=new Mesh(new PlaneGeometry(1,1),new MeshBasicMaterial());
    mesh.rotation.x=-Math.PI/2;root.add(mesh);return root;
  }};
  const grid=new Grid(['WW'],[{Name:'Water',TileCode:'W',BlocksMovement:'true'}]);
  const batches=buildGridTerrainBatches(grid,{name:'OldTownTutorial',source:{Island:'false'},models:{WaterTileModel:'source_water'}},library,new Map());
  assert.equal(batches.length,1);
  assert.equal(batches[0].count,2);
  assert.deepEqual(calls,[['source_water','water_tile_botend_1',false,true]]);
  disposeGridTerrainBatches(batches);
});
