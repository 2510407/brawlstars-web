import { NativeUI, type NativeState } from '../core/native';
import { CURRENT_COLLECTION_SORT_ORDER, CURRENT_COLLECTION_SORT_LABELS, type CurrentCollectionSort } from './current-collection-sort';

export const CURRENT_COLLECTION_SORT_POPUP_ROOTS = {
  row: 'button_chat_item',
  background: 'popover_9slice',
} as const;

export interface SortPopupRect { left: number; top: number; right: number; bottom: number }
export interface SortPopupLayout { left: number; top: number; width: number; height: number; rowHeight: number; placement: 'below' | 'above' }
export interface CurrentCollectionSortPopupResult { html: string; layout: SortPopupLayout }

const GAP = 8;
const EDGE = 8;
function validateGraph(native: NativeUI) {
  const { data } = native;
  if (data.exports[CURRENT_COLLECTION_SORT_POPUP_ROOTS.row] !== 28281 || data.exports[CURRENT_COLLECTION_SORT_POPUP_ROOTS.background] !== 31748)
    throw new Error('Current collection sort popup source roots changed');
  const row = data.clips[28281];
  const background = data.clips[31748];
  if (!row || row.names[2] !== 'txt' || !background || !['bubble', 'wick', 'fill'].every(name => background.names.includes(name)))
    throw new Error('Current collection sort popup graph is incomplete');
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function renderCurrentCollectionSortPopup(
  native: NativeUI,
  texts: Readonly<Record<string, string>>,
  currentSort: CurrentCollectionSort,
  viewportWidth: number,
  viewportHeight: number,
  anchor: SortPopupRect,
): CurrentCollectionSortPopupResult {
  validateGraph(native);
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight) || viewportWidth <= 0 || viewportHeight <= 0 ||
      ![anchor.left, anchor.top, anchor.right, anchor.bottom].every(Number.isFinite) || anchor.right < anchor.left || anchor.bottom < anchor.top)
    throw new Error('Invalid current collection sort popup viewport or anchor');
  if (!(CURRENT_COLLECTION_SORT_ORDER as readonly number[]).includes(currentSort)) throw new Error('Unknown current collection sort');

  const rowBounds = native.sourceBounds(28281);
  const rowSourceWidth = rowBounds[2] - rowBounds[0];
  const width = Math.max(1, Math.min(rowSourceWidth + 16, viewportWidth - Math.min(EDGE, viewportWidth / 2) * 2));
  const padding = Math.min(8, width / 4);
  const rowWidth = Math.max(1, width - padding * 2);
  const rowSourceHeight = rowBounds[3] - rowBounds[1];
  const rowScale = rowWidth / rowSourceWidth;
  const rowHeight = Math.max(1, rowSourceHeight * rowScale);
  const naturalHeight = CURRENT_COLLECTION_SORT_ORDER.length * rowHeight + 28;
  const belowTop = anchor.bottom + GAP;
  const aboveSpace = Math.max(1, anchor.top - GAP - EDGE);
  const belowSpace = Math.max(1, viewportHeight - EDGE - belowTop);
  const placement = belowSpace >= naturalHeight || belowSpace >= aboveSpace ? 'below' : 'above';
  const height = Math.min(naturalHeight, placement === 'below' ? belowSpace : aboveSpace);
  const aboveTop = anchor.top - GAP - height;
  const rawTop = placement === 'below' ? belowTop : aboveTop;
  const verticalInset = Math.min(EDGE, (viewportHeight - height) / 2);
  const top = Math.max(verticalInset, Math.min(viewportHeight - height - verticalInset, rawTop));
  const rawLeft = (anchor.left + anchor.right - width) / 2;
  const horizontalInset = Math.min(EDGE, (viewportWidth - width) / 2);
  const left = Math.max(horizontalInset, Math.min(viewportWidth - width - horizontalInset, rawLeft));
  const layout: SortPopupLayout = { left, top, width, height, rowHeight, placement };

  const bgId = native.data.exports[CURRENT_COLLECTION_SORT_POPUP_ROOTS.background];
  const bgRoot = CURRENT_COLLECTION_SORT_POPUP_ROOTS.background, bg = native.data.clips[bgId];
  const bubbleBounds = native.sourceBounds(bg.children[bg.names.indexOf('bubble')]);
  const pointerSpace = Math.min(12, height / 4), bodyTop = placement === 'below' ? pointerSpace : 0, bodyHeight = height - pointerSpace;
  const sx = width / (bubbleBounds[2] - bubbleBounds[0]), sy = bodyHeight / (bubbleBounds[3] - bubbleBounds[1]);
  const pointerX = Math.max(Math.min(32, width / 2), Math.min(width - Math.min(32, width / 2), (anchor.left + anchor.right) / 2 - left));
  const backgroundState: NativeState = { hidden: new Set([`${bgRoot}/fill`]), transforms: new Map([
    [`${bgRoot}/bubble`, [sx, 0, 0, sy, -bubbleBounds[0] * sx, bodyTop - bubbleBounds[1] * sy]],
    [`${bgRoot}/wick`, placement === 'below' ? [-1, 0, 0, -1, pointerX, bodyTop - 1.5] : [1, 0, 0, 1, pointerX, bodyHeight + 1.5]],
  ]) };
  const backgroundSvg = native.render(width, height, [{ name: bgRoot, x: 0, y: 0 }], backgroundState, 'current-sort-popup-bg-');
  const rowTextPath = native.describe(CURRENT_COLLECTION_SORT_POPUP_ROOTS.row, 4).find(item => item.path.endsWith('/txt') && native.data.texts[item.id])?.path;
  if (!rowTextPath) throw new Error('Current collection sort row text binding is missing');

  const rows = CURRENT_COLLECTION_SORT_ORDER.map((value, index) => {
    const tid = CURRENT_COLLECTION_SORT_LABELS[value];
    const label = texts[tid];
    if (label === undefined) throw new Error(`Current collection sort label is missing: ${tid}`);
    const textState: NativeState = { text: new Map([[rowTextPath, label]]) };
    const rowSvg = native.render(rowWidth, rowHeight, [{ name: CURRENT_COLLECTION_SORT_POPUP_ROOTS.row,
      x: -rowBounds[0] * rowScale, y: -rowBounds[1] * rowScale, scale: rowScale }], textState,
    `current-sort-row-${index}-`, { width: rowWidth, height: rowHeight });
    return `<button type="button" role="menuitemradio" aria-checked="${value === currentSort}" data-action="collection-sort-choice" data-value="${value}" aria-label="${escapeHtml(label)}" style="position:relative;flex:0 0 auto;display:block;width:100%;height:${rowHeight}px;margin:0;padding:0;border:0;background:transparent;line-height:0">${rowSvg}</button>`;
  }).join('');
  const safeId = 'current-collection-sort-popup';
  const innerTop = Math.max(0, rowHeight * 0.6 + rowBounds[1] * rowScale);
  const html = `<div id="${safeId}" class="current-collection-sort-popup" role="menu" aria-label="Collection sorting options" style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;box-sizing:border-box"><div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none">${backgroundSvg}</div><div class="current-collection-sort-rows" style="position:absolute;left:${padding}px;right:${padding}px;top:${bodyTop + Math.min(8, bodyHeight / 4)}px;bottom:${(placement === 'above' ? pointerSpace : 0) + Math.min(8, bodyHeight / 4)}px;overflow:auto;overscroll-behavior:contain"><div style="padding-top:${innerTop}px;display:flex;flex-direction:column;gap:0">${rows}</div></div></div>`;
  return { html, layout };
}

