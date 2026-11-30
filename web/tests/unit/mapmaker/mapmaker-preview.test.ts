import assert from 'node:assert/strict';
import test from 'node:test';
import { OrthographicCamera, Vector3 } from 'three';
import { mapMakerBoundedPoint, mapMakerClientToWorld, mapMakerWorldToClient, type MapMakerProjection } from '../../../src/render/terrain/mapmaker-preview';

const rect = { left: 40, top: 20, width: 900, height: 600 };
const base: MapMakerProjection = { width: 900, height: 600, centerX: 12, centerY: 8, viewHeight: 18 };

test('map preview projection round-trips and matches an orthographic Three camera on CPU', () => {
  const world = { x: 6.25, y: 10.5 };
  const client = mapMakerWorldToClient(world, rect, base)!;
  const recovered = mapMakerClientToWorld(client, rect, base)!;
  assert.ok(Math.abs(recovered.x - world.x) < 1e-10);
  assert.ok(Math.abs(recovered.y - world.y) < 1e-10);

  const camera = new OrthographicCamera(-base.viewHeight * (base.width / base.height) / 2,
    base.viewHeight * (base.width / base.height) / 2, base.viewHeight / 2, -base.viewHeight / 2, 0.1, 200);
  camera.position.set(base.centerX, 100, base.centerY);
  camera.up.set(0, 0, -1);
  camera.lookAt(base.centerX, 0, base.centerY);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const ndc = new Vector3(world.x, 0, world.y).project(camera);
  assert.ok(Math.abs((client.x - rect.left) / rect.width * 2 - 1 - ndc.x) < 1e-10);
  assert.ok(Math.abs(1 - (client.y - rect.top) / rect.height * 2 - ndc.y) < 1e-10);
});

test('pan changes center by pixel-scaled world units and cursor-anchored zoom holds the map point fixed', () => {
  const before = mapMakerClientToWorld({ x: 430, y: 270 }, rect, base)!;
  const panned: MapMakerProjection = { ...base, centerX: base.centerX - 45 / rect.height * base.viewHeight,
    centerY: base.centerY - 30 / rect.height * base.viewHeight };
  const afterPan = mapMakerClientToWorld({ x: 430, y: 270 }, rect, panned)!;
  assert.ok(Math.abs(afterPan.x - (before.x - 45 / rect.height * base.viewHeight)) < 1e-10);
  assert.ok(Math.abs(afterPan.y - (before.y - 30 / rect.height * base.viewHeight)) < 1e-10);

  const anchorClient = { x: 780, y: 140 };
  const anchor = mapMakerClientToWorld(anchorClient, rect, base)!;
  const zoomedHeight = base.viewHeight / 1.7;
  const unshifted: MapMakerProjection = { ...base, viewHeight: zoomedHeight };
  const unshiftedAnchor = mapMakerClientToWorld(anchorClient, rect, unshifted)!;
  const zoomed: MapMakerProjection = { ...unshifted,
    centerX: base.centerX + anchor.x - unshiftedAnchor.x,
    centerY: base.centerY + anchor.y - unshiftedAnchor.y };
  const held = mapMakerClientToWorld(anchorClient, rect, zoomed)!;
  assert.ok(Math.abs(held.x - anchor.x) < 1e-10);
  assert.ok(Math.abs(held.y - anchor.y) < 1e-10);
});

test('invalid viewport and points outside map bounds are handled as misses', () => {
  assert.equal(mapMakerClientToWorld({ x: 50, y: 50 }, { ...rect, width: 0 }, base), null);
  const world = mapMakerClientToWorld({ x: rect.left, y: rect.top }, rect, base)!;
  assert.equal(mapMakerBoundedPoint(world, 24, 16), null);
  const cell = mapMakerClientToWorld(mapMakerWorldToClient({ x: 23.99, y: 15.99 }, rect, base)!, rect, base)!;
  assert.deepEqual(mapMakerBoundedPoint(cell, 24, 16), cell);
  assert.equal(mapMakerBoundedPoint({ x: 24, y: 15 }, 24, 16), null);
});
