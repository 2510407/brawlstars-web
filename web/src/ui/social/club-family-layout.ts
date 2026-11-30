export interface ClubFamilyLayoutInput {
  contentWidth: number;
  contentHeight: number;
  anchorX: number;
  anchorY: number;
  offset?: number;
}

export interface ClubFamilyLayoutResult {
  rootPosition: readonly [number, number];
  bubbleWidth: number;
  bubbleHeight: number;
  bubblePosition: readonly [number, number];
  bubbleScaleSlots: readonly [number, 0, 0, number];
  contentPosition: readonly [number, number];
  wickPosition: readonly [number, number];
  wickRotationMatrixSlots: readonly [1, 0, 0, 1];
  displayPosition: readonly [number, number];
  bubbleGeometricTopY: number;
}

const f32 = Math.fround;
const PADDING = f32(16);
const BUBBLE_BASE_EXTENT = f32(96);
const BUBBLE_HALF_EXTENT = f32(48);

export function computeClubFamilyLayout(input: ClubFamilyLayoutInput): ClubFamilyLayoutResult {
  const { contentWidth, contentHeight, anchorX, anchorY } = input;
  const offset = input.offset ?? 0;
  const incoming = [contentWidth, contentHeight, anchorX, anchorY, offset];
  if (!incoming.every(Number.isFinite)) throw new RangeError('Club/family layout inputs must be finite numbers');
  if (contentWidth <= 0 || contentHeight <= 0) throw new RangeError('Content dimensions must be positive');

  const width = f32(contentWidth), height = f32(contentHeight);
  const x = f32(anchorX), y = f32(anchorY), yOffset = f32(offset);
  if (![width, height, x, y, yOffset].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new RangeError('Club/family layout inputs must remain valid in binary32 precision');
  }
  const insetTotal = f32(f32(PADDING * f32(2)) * f32(2));
  const bubbleWidth = f32(width + insetTotal);
  const bubbleHeight = f32(height + insetTotal);
  const scaleX = f32(bubbleWidth / BUBBLE_BASE_EXTENT);
  const scaleY = f32(bubbleHeight / BUBBLE_BASE_EXTENT);
  const bubbleY = f32(-f32(f32(PADDING * f32(2)) + f32(height / f32(2))));
  const rootYSource = f32(y - yOffset);
  if (!Number.isFinite(rootYSource)) throw new RangeError('Anchor minus offset must remain finite in binary32 precision');
  const topY = f32(bubbleY - f32(BUBBLE_HALF_EXTENT * scaleY));

  return {
    rootPosition: [f32(Math.floor(x)), f32(Math.floor(rootYSource))],
    bubbleWidth: f32(scaleX * BUBBLE_BASE_EXTENT),
    bubbleHeight: f32(scaleY * BUBBLE_BASE_EXTENT),
    bubblePosition: [0, bubbleY],
    bubbleScaleSlots: [scaleX, 0, 0, scaleY],
    contentPosition: [f32(-f32(width / f32(2))), f32(-f32(height + f32(PADDING * f32(2))))],
    wickPosition: [0, f32(1.5)],
    wickRotationMatrixSlots: [1, 0, 0, 1],
    displayPosition: [0, 0],
    bubbleGeometricTopY: topY,
  };
}
