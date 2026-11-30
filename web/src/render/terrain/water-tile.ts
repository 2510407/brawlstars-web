import type { Grid } from '../../game/arena/grid';
import source from './water-tile-cases.json';

export function nativeWaterTileCase(mask: number) {
  if (!Number.isInteger(mask) || mask < 0 || mask > 255) throw new Error('Invalid native water neighbor mask');
  const pose = source.poses[source.masks[mask]];
  if (!pose) throw new Error('Native water dispatch table is incomplete');
  return pose;
}

const NEIGHBORS = [[-1, 0, 128], [-1, -1, 64], [0, -1, 32], [1, -1, 16],
  [1, 0, 8], [1, 1, 4], [0, 1, 2], [-1, 1, 1]] as const;

export function waterTilePose(grid: Pick<Grid, 'cells' | 'definitions' | 'width' | 'height'>,
  x: number, y: number, island: boolean) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= grid.width || y >= grid.height)
    throw new Error('Water tile is outside its source grid');
  const name = grid.definitions.get(grid.cells[y][x])?.Name;
  if (!name) throw new Error('Water TileData identity is unresolved');
  let mask = 0;
  for (const [dx, dy, bit] of NEIGHBORS) {
    const nx = x + dx, ny = y + dy;
    const same = nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height
      ? island : grid.definitions.get(grid.cells[ny][nx])?.Name === name;
    if (same) mask |= bit;
  }
  return { ...nativeWaterTileCase(mask), mask };
}
