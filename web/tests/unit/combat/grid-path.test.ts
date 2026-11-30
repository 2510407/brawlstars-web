import assert from 'node:assert/strict';
import test from 'node:test';
import { Grid } from '../../../src/game/arena/grid';

test('reused pathfinding buffers preserve earlier paths and observe subsequent tile changes', () => {
  const grid = new Grid(['.....', '..M..', '..M..', '..M..', '.....'], [
    { Name: 'Open', TileCode: '.' },
    { Name: 'Wall', TileCode: 'M', BlocksMovement: 'true', IsDestructible: 'true' },
  ]);
  const start = { x: 0.5, y: 2.5 }, target = { x: 4.5, y: 2.5 };
  const path = grid.path(start, target), snapshot = structuredClone(path);
  assert.ok(path.length > 4);
  grid.path(target, start); assert.deepEqual(path, snapshot);
  assert.equal(grid.destroy(2.5, 2.5), true);
  assert.equal(grid.path(start, target).length, 4);
  grid.cells[2][2] = 'M';
  assert.deepEqual(grid.path(start, target), snapshot);
});
