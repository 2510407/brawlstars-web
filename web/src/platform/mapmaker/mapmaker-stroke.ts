type Cell = Readonly<{ x: number; y: number }>;

export function* nativeStrokeCells(from: Cell, to: Cell): Generator<Cell> {
  const values = [from.x, from.y, to.x, to.y];
  if (!values.every(value => Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff)) throw new RangeError('Stroke cells must be signed integers');
  const dx = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
  if (dx > 0x7fffffff || dy > 0x7fffffff) throw new RangeError('Stroke delta exceeds signed grid range');
  let x = from.x, y = from.y;
  const sx = to.x > x ? 1 : -1, sy = to.y > y ? 1 : -1;
  let error = Math.trunc((dx <= dy ? -dy : dx) / 2);
  while (x !== to.x || y !== to.y) {
    const previous = error;
    if (previous > -dx) { x += sx; error -= dy; }
    if (previous < dy) { y += sy; error += dx; }
    yield { x, y };
  }
}
