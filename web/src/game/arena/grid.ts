import { clamp, distance } from '../core/math';
import type { Row, Vec } from '../core/types';
import { gridTileDefinitions } from './grid-tile-definitions';

const NEIGHBORS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export class Grid {
  readonly width: number;
  readonly height: number;
  readonly cells: string[][];
  readonly definitions: Map<string, Row>;
  readonly spawns = new Map<string, Vec[]>();
  revision = 0;
  private readonly pathPrevious: Int32Array;
  private readonly pathQueue: Int32Array;
  private readonly pathTraversable: Uint8Array;

  constructor(rows: string[], tiles: Row[]) {
    if (!rows.length || rows.some(r => r.length !== rows[0].length)) throw new Error('Invalid map dimensions');
    this.width = rows[0].length;
    this.height = rows.length;
    this.pathPrevious = new Int32Array(this.width * this.height);
    this.pathQueue = new Int32Array(this.width * this.height);
    this.pathTraversable = new Uint8Array(this.width * this.height);
    this.cells = rows.map(r => [...r]);
    this.definitions = gridTileDefinitions(tiles);
    this.cells.forEach((row, y) => row.forEach((code, x) => {
      if (/^[0-9]$/.test(code)) {
        const list = this.spawns.get(code) ?? [];
        list.push({ x: x + 0.5, y: y + 0.5 });
        this.spawns.set(code, list);
      }
    }));
  }

  code(x: number, y: number) { return this.cells[Math.floor(y)]?.[Math.floor(x)] ?? 'I'; }
  tile(x: number, y: number) { return this.definitions.get(this.code(x, y)); }
  blocked(x: number, y: number, projectile = false) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return true;
    return this.tile(x, y)?.[projectile ? 'BlocksProjectiles' : 'BlocksMovement'] === 'true';
  }
  forest(x: number, y: number) { return this.tile(x, y)?.IsForest === 'true'; }

  fits(x: number, y: number, radius = 0.35) {
    for (let ty = Math.floor(y - radius); ty <= Math.floor(y + radius); ty++) {
      for (let tx = Math.floor(x - radius); tx <= Math.floor(x + radius); tx++) {
        if (!this.blocked(tx + 0.5, ty + 0.5)) continue;
        const closestX = clamp(x, tx, tx + 1);
        const closestY = clamp(y, ty, ty + 1);
        if (Math.hypot(x - closestX, y - closestY) < radius) return false;
      }
    }
    return true;
  }

  lineClear(a: Vec, b: Vec) {
    const steps = Math.ceil(distance(a, b) * 8);
    for (let i = 0; i <= steps; i++) {
      const t = i / (steps || 1);
      if (this.blocked(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, true)) return false;
    }
    return true;
  }

  destroy(x: number, y: number) {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (this.tile(x, y)?.IsDestructible !== 'true' || !this.cells[ty]?.[tx]) return false;
    this.cells[ty][tx] = '.';
    this.revision++;
    return true;
  }

  nearestOpen(target: Vec): Vec {
    const x = clamp(Math.floor(target.x), 0, this.width - 1);
    const y = clamp(Math.floor(target.y), 0, this.height - 1);
    for (let radius = 0; radius < Math.max(this.width, this.height); radius++) {
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const point = { x: x + dx + 0.5, y: y + dy + 0.5 };
        if (this.fits(point.x, point.y)) return point;
      }
    }
    throw new Error('Map has no traversable spawn');
  }

  path(start: Vec, target: Vec): Vec[] {
    const goal = this.nearestOpen(target);
    const sx = clamp(Math.floor(start.x), 0, this.width - 1);
    const sy = clamp(Math.floor(start.y), 0, this.height - 1);
    const end = Math.floor(goal.y) * this.width + Math.floor(goal.x);
    const begin = sy * this.width + sx;
    const previous = this.pathPrevious.fill(-1);
    const traversable = this.pathTraversable.fill(0);
    previous[begin] = begin;
    const queue = this.pathQueue;
    queue[0] = begin;
    let length = 1;
    for (let cursor = 0; cursor < length; cursor++) {
      const index = queue[cursor];
      if (index === end) break;
      const x = index % this.width;
      const y = Math.floor(index / this.width);
      for (const [dx, dy] of NEIGHBORS) {
        const nx = x + dx;
        const ny = y + dy;
        const next = ny * this.width + nx;
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height || previous[next] !== -1) continue;
        if (!traversable[next]) traversable[next] = this.fits(nx + 0.5, ny + 0.5) ? 1 : 2;
        if (traversable[next] !== 1) continue;
        previous[next] = index;
        queue[length++] = next;
      }
    }
    if (previous[end] === -1) return [];
    const result: Vec[] = [];
    for (let p = end; p !== begin; p = previous[p]) result.push({ x: p % this.width + 0.5, y: Math.floor(p / this.width) + 0.5 });
    return result.reverse();
  }
}
