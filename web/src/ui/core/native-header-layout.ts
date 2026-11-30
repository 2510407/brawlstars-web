import type { NativeState, NativeUI } from './native';

export const NATIVE_HEADER_LAYOUT = { authoredHalfWidth: 512 } as const;

export function nativeHeaderTransforms(native: NativeUI, rootName: string, width: number): NonNullable<NativeState['transforms']> {
  const root = native.data.clips[native.data.exports[rootName]];
  if (!root || !Number.isSafeInteger(width) || width <= 0) throw new Error('Native header root or viewport is invalid');
  const transforms: NonNullable<NativeState['transforms']> = new Map();
  for (const name of ['button_back', 'button_home', 'header_bgr']) {
    const slot = root.names.indexOf(name), placement = root.frames[0]?.find(entry => entry[0] === slot);
    const matrix = placement && native.data.matrices[placement[1]];
    if (slot < 0 || !matrix) throw new Error(`Native header binding is missing: ${rootName}/${name}`);
    const next = [...matrix] as typeof matrix;
    if (name === 'header_bgr') {
      const bounds = native.sourceBounds(root.children[slot]);
      const measuredWidth = Math.abs(matrix[0]) * (bounds[2] - bounds[0]);
      if (!Number.isFinite(measuredWidth) || measuredWidth <= 0) throw new Error('Native header background has no width');
      next[0] = Math.fround(Math.fround(Math.fround(matrix[0]) * width) / Math.fround(measuredWidth));
    } else {
      const offset = name === 'button_back' ? NATIVE_HEADER_LAYOUT.authoredHalfWidth : -NATIVE_HEADER_LAYOUT.authoredHalfWidth;
      const edge = name === 'button_back' ? -width / 2 : width / 2;
      next[4] = Math.floor(Math.fround(Math.fround(Math.fround(matrix[4]) + offset) + edge));
      next[5] = Math.floor(Math.fround(matrix[5]));
    }
    transforms.set(`${rootName}/${name}`, next);
  }
  return transforms;
}
