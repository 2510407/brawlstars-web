
export type SkinSelectorBounds = readonly [left: number, top: number, right: number, bottom: number];

export interface SkinSelectorPoint {
  x: number;
  y: number;
}

export interface SkinSelectorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SkinSelectorViewportMetrics {
  screenHeight: number;
  topInset: number;
  bottomInset: number;
  uiScale: number;
}

export interface SkinSelectorLayoutRow {
  skinName: string;
  frame: string;
  owned: boolean;
  selected: boolean;
  bounds: SkinSelectorBounds;
  actorSlotBounds?: SkinSelectorBounds | null;
  itemTemplate?: string;
}

export interface SkinSelectorLayoutOptions {
  rows: readonly SkinSelectorLayoutRow[];
  mode?: 'standard' | 'buddy';
  viewport: SkinSelectorViewportMetrics;
  cellBounds?: SkinSelectorBounds;
  buddyTitleHeight?: number;
  hostPosition?: SkinSelectorPoint;
  scrollTop?: number;
}

export interface SkinSelectorLayoutItem {
  skinName: string;
  frame: string;
  itemTemplate?: string;
  owned: boolean;
  selected: boolean;
  index: number;
  row: number;
  column: number;
  anchor: SkinSelectorPoint;
  cardRect: SkinSelectorRect;
  cellRect: SkinSelectorRect;
  actorSlotRect: SkinSelectorRect | null;
}

export interface SkinSelectorLayout {
  coordinateSpace: 'source-ui-units';
  columns: 1 | 2;
  rowStart: number;
  cellBounds: SkinSelectorBounds;
  cellSize: { width: number; height: number };
  viewport: { width: 575; height: number };
  clipRect: SkinSelectorRect;
  host: {
    rect: SkinSelectorRect;
    position: SkinSelectorPoint;
    contentTranslation: SkinSelectorPoint;
    effectiveTranslation: SkinSelectorPoint;
    contentHeight: number;
    maxScrollTop: number;
    scrollTop: number;
  };
  items: SkinSelectorLayoutItem[];
}

export const STANDARD_AVAILABLE_CELL_BOUNDS: SkinSelectorBounds = [
  -65.9306640625,
  -61.1953125,
  65.9306640625,
  65.5,
];

const SCROLL_CLIP = { x: -2, y: -78, width: 575 } as const;
const STANDARD_ROW_START = 20;

function validateBounds(bounds: SkinSelectorBounds, label: string): { width: number; height: number } {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) {
    throw new TypeError(`${label} must contain four finite coordinates`);
  }
  const width = bounds[2] - bounds[0];
  const height = bounds[3] - bounds[1];
  if (!(width > 0 && height > 0)) throw new RangeError(`${label} must have positive width and height`);
  return { width, height };
}

function rectAtBounds(anchor: SkinSelectorPoint, bounds: SkinSelectorBounds): SkinSelectorRect {
  return {
    x: anchor.x + bounds[0],
    y: anchor.y + bounds[1],
    width: bounds[2] - bounds[0],
    height: bounds[3] - bounds[1],
  };
}

export function layoutSkinSelector(options: SkinSelectorLayoutOptions): SkinSelectorLayout {
  const mode = options.mode ?? 'standard';
  const buddy = mode === 'buddy';
  const columns: 1 | 2 = buddy ? 1 : 2;
  const { screenHeight, topInset, bottomInset } = options.viewport;
  let uiScale = options.viewport.uiScale;
  if (uiScale === 0) uiScale = 0.1;
  if (![screenHeight, topInset, bottomInset, uiScale].every(Number.isFinite) || screenHeight <= 0 || uiScale <= 0) {
    throw new RangeError('Skin selector native viewport metrics are invalid');
  }

  if (buddy && !options.cellBounds) {
    throw new Error('Buddy selector layout requires source-local buddy cell bounds');
  }
  if (buddy && (!Number.isFinite(options.buddyTitleHeight) || (options.buddyTitleHeight ?? -1) < 0)) {
    throw new Error('Buddy selector layout requires the measured native title height');
  }
  const cellBounds = options.cellBounds ?? STANDARD_AVAILABLE_CELL_BOUNDS;
  const { width: cellWidth, height: cellHeight } = validateBounds(cellBounds, 'cellBounds');
  for (const [index, item] of options.rows.entries()) {
    if (!item.skinName || typeof item.skinName !== 'string' || !item.frame || typeof item.frame !== 'string') {
      throw new TypeError(`Selector row ${index} needs a skin name and frame`);
    }
    validateBounds(item.bounds, `rows[${index}].bounds`);
    if (item.actorSlotBounds) validateBounds(item.actorSlotBounds, `rows[${index}].actorSlotBounds`);
  }

  const requestedScrollTop = options.scrollTop ?? 0;
  const hostPosition = options.hostPosition ?? { x: 0, y: 0 };
  if (!Number.isFinite(requestedScrollTop) || !Number.isFinite(hostPosition.x) || !Number.isFinite(hostPosition.y)) {
    throw new RangeError('Skin selector position and scroll values must be finite');
  }

  const viewportHeight = Math.max(0, screenHeight - Math.trunc((topInset + bottomInset) / uiScale));
  const rowStart = STANDARD_ROW_START + (buddy ? options.buddyTitleHeight! : 0);
  const placed = options.rows.map((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const anchor = {
      x: cellWidth * (column + 0.5),
      y: rowStart + cellHeight * (row + 0.5),
    };
    const cardRect = rectAtBounds(anchor, item.bounds);
    const actorBounds = item.actorSlotBounds;
    const actorSlotRect = actorBounds
      ? {
          x: cardRect.x + actorBounds[0],
          y: cardRect.y + actorBounds[1],
          width: actorBounds[2] - actorBounds[0],
          height: actorBounds[3] - actorBounds[1],
        }
      : null;
    return {
      skinName: item.skinName,
      frame: item.frame,
      ...(item.itemTemplate === undefined ? {} : { itemTemplate: item.itemTemplate }),
      owned: item.owned,
      selected: item.selected,
      index,
      row,
      column,
      anchor,
      cardRect,
      cellRect: rectAtBounds(anchor, cellBounds),
      actorSlotRect,
    };
  });

  const clipBottom = SCROLL_CLIP.y + viewportHeight;
  const contentBottom = placed.reduce((bottom, item) => Math.max(bottom, item.cardRect.y + item.cardRect.height), 0);
  const contentTop = placed.reduce((top, item) => Math.min(top, item.cardRect.y), rowStart);
  const maxScrollTop = Math.max(0, contentBottom - clipBottom);
  const scrollTop = Math.min(maxScrollTop, Math.max(0, requestedScrollTop));
  const contentTranslation = { x: 0, y: -scrollTop };

  return {
    coordinateSpace: 'source-ui-units',
    columns,
    rowStart,
    cellBounds,
    cellSize: { width: cellWidth, height: cellHeight },
    viewport: { width: SCROLL_CLIP.width, height: viewportHeight },
    clipRect: { ...SCROLL_CLIP, height: viewportHeight },
    host: {
      rect: { ...SCROLL_CLIP, height: viewportHeight },
      position: { ...hostPosition },
      contentTranslation,
      effectiveTranslation: { x: hostPosition.x, y: hostPosition.y + contentTranslation.y },
      contentHeight: Math.max(0, contentBottom - Math.min(0, contentTop)),
      maxScrollTop,
      scrollTop,
    },
    items: placed,
  };
}

