import type { NativeAssets } from '../shell/native-assets';
import { viewport } from '../shell/native-assets';
import { CURRENT_COLLECTION_BUILD } from './current-collection-build';
import { COLLECTION_LAYOUT, currentCollectionRows } from './current-collection-layout';
import { resizeNativeWidth } from '../core/native-screen-header-layout';

export const COLLECTION_SECTION_HEADER_SOURCE = {
  root: 'separator_brawlers_class',
  rootId: 425,
  sourceSha256: '93a1f92e026056e1a85cbdf487f6c137fcd8231513fa1b1da4b5c096a8fec1a0',
  textPath: 'separator_brawlers_class/txt',
  classIconPath: 'separator_brawlers_class/icon_brawler_class',
} as const;

export function collectionSectionHeaderPosition(sectionX: number) {
  if (!Number.isFinite(sectionX)) throw new Error('Collection section x must be finite');
  return { x: sectionX, y: COLLECTION_LAYOUT.tile_top - COLLECTION_LAYOUT.header_offset };
}

export function collectionSectionHeaderSafeLeftOrigin(leftInset: number, scale: number) {
  if (!Number.isFinite(leftInset) || leftInset < 0 || !Number.isFinite(scale) || scale <= 0)
    throw new Error('Collection section viewport metrics are invalid');
  return leftInset / Math.max(scale, 0.01);
}

export function collectionSectionHeaderBackgroundWidth(itemCount: number, rows: number) {
  if (!Number.isSafeInteger(itemCount) || itemCount < 0 || !Number.isSafeInteger(rows) || rows < 1)
    throw new Error('Collection section dimensions are invalid');
  if (itemCount === 0) return 0;
  const columns = Math.ceil(itemCount / rows);
  return COLLECTION_LAYOUT.category_gap
    + (COLLECTION_LAYOUT.tile_gap_x + COLLECTION_LAYOUT.tile_width) * columns
    - 2 * COLLECTION_LAYOUT.tile_gap_x;
}

export function syncCollectionSectionHeader(header: HTMLElement, visibleCount: number) {
  if (!Number.isSafeInteger(visibleCount) || visibleCount < 0)
    throw new Error('Collection section visible count is invalid');
  const rows = Number(header.dataset.sectionRows);
  const viewportWidth = Number(header.dataset.sectionViewportWidth);
  const authoredWidth = Number(header.dataset.backgroundAuthoredWidth);
  const baseMatrix = (header.dataset.backgroundBaseMatrix ?? '').split(',').map(Number);
  if (!Number.isSafeInteger(rows) || rows < 1 || !Number.isFinite(viewportWidth) || viewportWidth <= 0
    || !Number.isFinite(authoredWidth) || authoredWidth <= 0 || baseMatrix.length !== 6
    || !baseMatrix.every(Number.isFinite)) throw new Error('Collection section header metadata is invalid');

  const targetWidth = visibleCount > 0 ? collectionSectionHeaderBackgroundWidth(visibleCount, rows) : 0;
  const renderWidth = Math.max(viewportWidth, targetWidth);
  const svg = header.querySelector<SVGSVGElement>('svg.native-scene');
  const background = header.querySelector<SVGGElement>(`[data-native-path="${COLLECTION_SECTION_HEADER_SOURCE.root}/bg"]`);
  const backgroundTransform = background?.parentElement;
  if (!svg || !background || !backgroundTransform) throw new Error('Collection section header SVG bindings are missing');

  if (visibleCount > 0) {
    backgroundTransform.setAttribute('transform', `matrix(${resizeNativeWidth(baseMatrix, authoredWidth, targetWidth).join(' ')})`);
    background.style.removeProperty('display');
  } else {
    background.style.display = 'none';
  }
  svg.setAttribute('viewBox', `0 0 ${renderWidth} 94`);
  header.dataset.sectionVisibleCount = String(visibleCount);
  header.dataset.sectionBackgroundWidth = String(targetWidth);
  header.style.width = `calc(${renderWidth}px * var(--ui-scale))`;
  header.style.height = `calc(94px * var(--ui-scale))`;
}

export function formatCollectionSectionHeader(texts: Record<string, string>, count: number, total: number) {
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(total) || total < count)
    throw new Error('Collection section counts are invalid');
  const template = texts.TID_HERO_LIST_LABEL_NEW;
  if (typeof template !== 'string') throw new Error('Collection section title localization is missing');
  return template.replace('<COUNT>', String(count)).replace('<TOTAL>', String(total));
}

export function collectionSectionHeader(assets: NativeAssets, sectionX: number, count: number, total: number, visibleCount = count) {
  const native = assets.collection;
  if (native.data.source.sourceSha256 !== COLLECTION_SECTION_HEADER_SOURCE.sourceSha256
    || native.data.source.unresolved.length
    || native.data.exports[COLLECTION_SECTION_HEADER_SOURCE.root] !== COLLECTION_SECTION_HEADER_SOURCE.rootId
    || native.data.source.sourceSha256 !== CURRENT_COLLECTION_BUILD.sourceSha256)
    throw new Error('Collection section header belongs to a different source graph');

  const position = collectionSectionHeaderPosition(sectionX);
  const state = assets.state(native, COLLECTION_SECTION_HEADER_SOURCE.root);
  state.text.set(COLLECTION_SECTION_HEADER_SOURCE.textPath,
    formatCollectionSectionHeader(assets.texts, count, total));
  state.hidden.add(COLLECTION_SECTION_HEADER_SOURCE.classIconPath);

  const { width } = viewport();
  const rows = currentCollectionRows(viewport().height).rows;
  const rootClip = native.data.clips[COLLECTION_SECTION_HEADER_SOURCE.rootId];
  const bgSlot = rootClip.names.indexOf('bg');
  const bgFrame = rootClip.frames[0]?.find(entry => entry[0] === bgSlot);
  const bgId = native.findPath(`${COLLECTION_SECTION_HEADER_SOURCE.root}/bg`);
  if (bgSlot < 0 || !bgFrame || bgId === undefined)
    throw new Error('Collection section background binding is missing');
  const matrix = native.data.matrices[bgFrame[1]];
  const bounds = native.sourceBounds(bgId);
  const authoredWidth = bounds[2] - bounds[0];
  if (!matrix || !Number.isFinite(authoredWidth) || authoredWidth <= 0)
    throw new Error('Collection section background geometry is invalid');
  const initialWidth = collectionSectionHeaderBackgroundWidth(visibleCount, rows);
  state.transforms.set(`${COLLECTION_SECTION_HEADER_SOURCE.root}/bg`, resizeNativeWidth(matrix, authoredWidth, initialWidth));

  const renderWidth = Math.max(width, initialWidth);
  const header = `<div class="native-header native-collection-section-header" data-native-section-x="${position.x}" data-section-rows="${rows}" data-section-viewport-width="${width}" data-section-visible-count="${visibleCount}" data-section-background-width="${initialWidth}" data-background-authored-width="${authoredWidth}" data-background-base-matrix="${matrix.join(',')}" style="left:0;right:auto;width:calc(${renderWidth}px * var(--ui-scale));height:calc(94px * var(--ui-scale))">${native.render(
    width, 94, [{ name: COLLECTION_SECTION_HEADER_SOURCE.root, x: position.x, y: position.y }], state, undefined,
    { width: renderWidth, height: 94 },
  )}</div>`;
  return header;
}
