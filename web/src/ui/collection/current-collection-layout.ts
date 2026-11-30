import { CURRENT_COLLECTION_BUILD } from './current-collection-build';

const f = Math.fround;
export const COLLECTION_LAYOUT = CURRENT_COLLECTION_BUILD.layout;

export function currentCollectionClassHudVisible(sort: number, context: number) {
  return sort === 9 && context === 0;
}

export function currentCollectionRows(height: number, scale = 1, topInset = 0, bottomInset = 0) {
  if (!Number.isSafeInteger(height) || height < 1 || ![scale, topInset, bottomInset].every(Number.isFinite)
    || scale < 0 || topInset < 0 || bottomInset < 0) throw new Error('Invalid collection viewport');
  const safeHeight = (height - Math.trunc(f(f(f(topInset) + f(bottomInset)) / (f(scale) || f(.1))))) | 0;
  const available = f(f(COLLECTION_LAYOUT.tile_gap_y - f(COLLECTION_LAYOUT.tile_top + COLLECTION_LAYOUT.tile_bottom)) + f(safeHeight));
  const stride = f(COLLECTION_LAYOUT.tile_height + COLLECTION_LAYOUT.tile_gap_y);
  const rows = Math.max(3, Math.min(6, Math.trunc(f(available / stride))));
  const top = f(COLLECTION_LAYOUT.tile_top + f(f(available - rows * stride) * .5));
  return { rows, top, stride };
}
