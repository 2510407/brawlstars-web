export const MAPMAKER_GALLERY_LAYOUT = { rows: 2, headerInset: 20 } as const;
const f = Math.fround;

export function layoutMapMakerCards(dimensions: readonly (readonly [number, number])[], viewportHeight: number, leftInset = 0, headerExtent = 0) {
  if (![viewportHeight, leftInset, headerExtent].every(Number.isFinite) || viewportHeight <= 0
    || dimensions.some(size => size.length !== 2 || !size.every(value => Number.isFinite(value) && value > 0))) {
    throw new Error('Map Maker gallery dimensions are invalid');
  }
  let x = f(leftInset), y = Math.max(f(f(headerExtent) - MAPMAKER_GALLERY_LAYOUT.headerInset), 0);
  const startX = x, startY = y;
  const centerY = f(f(viewportHeight) * 0.5);
  let lastWidth = 0, row = 0;
  const positions = dimensions.map(([sourceWidth, sourceHeight]) => {
    const width = f(sourceWidth), height = f(sourceHeight);
    const result = {
      x: Math.floor(f(x + f(width * 0.5))),
      y: Math.floor(f(centerY + f(height * f(row - 0.5)))),
    };
    lastWidth = width;
    if (++row === MAPMAKER_GALLERY_LAYOUT.rows) {
      x = f(x + width);
      y = f(y + height);
      row = 0;
    }
    return result;
  });
  const right = f(x + (row ? lastWidth : -0));
  return { positions, extent: [right, y], size: [f(right - startX), f(y - startY)] };
}
