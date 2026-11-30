const SOURCE = { halfWidth: 512 } as const;
const f = Math.fround;

export function passHeaderSide(width: number, authoredX: number, authoredY: number, side: 'left' | 'right'): [number, number] {
  if (!Number.isSafeInteger(width) || width < 1 || ![authoredX, authoredY].every(Number.isFinite)) throw new Error('Invalid Pass header geometry');
  const offset = side === 'left' ? SOURCE.halfWidth : -SOURCE.halfWidth;
  const half = f(width * (side === 'left' ? -.5 : .5));
  return [Math.floor(f(f(f(authoredX) + offset) + half)), Math.floor(f(authoredY))];
}

export function passRootPosition(width: number, height: number, mode: 1 | 2 | 5): [number, number] {
  if (![width, height].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Invalid Pass root geometry');
  return [mode === 5 ? 0 : Math.floor(f(width * .5)), mode === 2 ? 0 : Math.floor(f(height * .5))];
}
