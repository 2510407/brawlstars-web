import type { NativeState, NativeUI } from './native';

let measure: CanvasRenderingContext2D | null = null;

export function nativeAmountState(native: NativeUI, root: string, amount: number): NativeState {
  const state: NativeState = { text: new Map([[`${root}/amount_txt`, String(amount)]]), transforms: new Map() };
  const clip = native.data.clips[native.data.exports[root]];
  const icon = clip.names.indexOf('icon'), text = clip.names.indexOf('amount_txt');
  if (icon < 0 || text < 0 || typeof document === 'undefined') return state;
  measure ??= document.createElement('canvas').getContext('2d');
  if (!measure) return state;
  const field = native.data.texts[clip.children[text]];
  const entry = clip.frames[0].find(item => item[0] === icon);
  if (!field || !entry) return state;
  measure.font = `${field.font_size}px Lilita`;
  const shift = Math.fround((measure.measureText('99').width - measure.measureText(String(amount)).width) / 2);
  const matrix = [...native.data.matrices[entry[1]]] as [number, number, number, number, number, number];
  matrix[4] = Math.fround(matrix[4] + shift);
  state.transforms!.set(`${root}/icon`, matrix);
  return state;
}
