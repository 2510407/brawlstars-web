import type { NativeState, NativeUI } from './native';

type Point = readonly [number, number];
type Matrix = [number, number, number, number, number, number];

export function resizeNativeWidth(matrix: readonly number[], currentWidth: number, targetWidth: number): Matrix {
  const f = Math.fround;
  if (matrix.length !== 6 || ![...matrix, currentWidth, targetWidth].every(v => Number.isFinite(v) && Number.isFinite(f(v)))) throw new RangeError('Width resize inputs must be finite float32');
  const ratio = f(currentWidth) > 0 ? f(f(targetWidth) / f(currentWidth)) : 1;
  const next = [...matrix] as Matrix;
  next[0] = f(f(matrix[0]!) * ratio);
  next[2] = f(f(matrix[2]!) * ratio);
  return next;
}

export function screenHeaderTransforms(native: NativeUI, rootName: string, left: Point, right: Point): NonNullable<NativeState['transforms']> {
  const f = Math.fround;
  if (![...left, ...right].every(v => Number.isFinite(v) && Number.isFinite(f(v)))) throw new RangeError('Header projections must be finite float32');
  const root = native.data.clips[native.data.exports[rootName]];
  if (!root) throw new Error(`ScreenHeader root is missing: ${rootName}`);
  const matrix = (name: string) => {
    const slot = root.names.indexOf(name), placement = root.frames[0]?.find(e => e[0] === slot);
    return placement ? native.data.matrices[placement[1]] : undefined;
  };
  const back = matrix('button_back'), home = matrix('button_home');
  if (!back || !home) throw new Error('ScreenHeader Back/Home bindings are missing');
  const transforms: NonNullable<NativeState['transforms']> = new Map();
  for (const name of ['button_back', 'button_home', 'title_txt', 'button_value_list', 'header_gem_resource', 'header_power_points_resource', 'header_craft_resource', 'header_cosmetic_coins_resource']) {
    const original = matrix(name);
    if (!original) continue;
    const next = [...original] as typeof original;
    if (name === 'button_back' || name === 'button_home') {
      next[4] = Math.floor(f(name === 'button_back' ? left[0] : right[0]));
      next[5] = Math.floor(f(right[1]));
    } else {
      const title = name === 'title_txt';
      next[4] = Math.floor(f(f(f(original[4]) - f(title ? back[4] : home[4])) + f(title ? left[0] : right[0])));
      next[5] = Math.floor(f(original[5]));
    }
    transforms.set(`${rootName}/${name}`, next);
  }
  return transforms;
}
