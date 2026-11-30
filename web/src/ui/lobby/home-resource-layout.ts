
export const HOME_RESOURCE_LAYOUT_SOURCE = {
  elfSha256: "ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74",
  graphSha256: "79edeb5f69a5c13dcffd48f36437c4a4bf7e67b96e8be6db00939f3068a99f8f",
  layoutRva: 0x92a964,
  geometryRva: 0x5f9b4c,
  floorPositionHelperRva: 0x5f9af0,
  contentWidthRva: 0x92b57c,
  contentHeightRva: 0x92b49c,
  popoverHeightProviderFixture: 0x33001008,
  setScaleXRva: 0x5fa060,
  setScaleYRva: 0x5fa004,
  rotationRva: 0x60adac,
  mode: 2,
  bubbleExtent: 96,
  bubbleHalfExtent: 48,
  wickBounds: [-11, -18, 6, -4] as const,
  wickTopGap: 1.5,
} as const;

export interface HomeResourceLayoutInput {
  contentWidth: number;
  contentHeight: number;
  anchorX: number;
  anchorY: number;
  offset: number;
  padding: number;
  syntheticPopoverHeight: number;
}

export interface HomeResourceLayoutResult {
  rootPosition: readonly [number, number];
  displayLocalY: number;
  fillInsets: readonly [number, number, number, number];
  anchorStored: readonly [number, number];
  layoutFlag: 0;
  contentPosition: readonly [number, number];
  bubblePosition: readonly [number, number];
  wickPosition: readonly [number, number];
  bubbleScaleSlots: readonly [number, 0, 0, number];
  wickRotationMatrixSlots: readonly [-1, 0, 0, -1];
  bubbleWidth: number;
  bubbleHeight: number;
  wickYRelativeToBubbleY: number;
  bubbleGeometricTopY: number;
  wickYRelativeToBubbleGeometricTop: number;
}

const f32 = (value: number): number => Math.fround(value);

export function computeHomeResourceLayout(input: HomeResourceLayoutInput): HomeResourceLayoutResult {
  const {
    contentWidth,
    contentHeight,
    anchorX,
    anchorY,
    offset,
    padding,
    syntheticPopoverHeight,
  } = input;

  const values = [contentWidth, contentHeight, anchorX, anchorY, offset, padding, syntheticPopoverHeight];
  if (!values.every(Number.isFinite)) {
    throw new RangeError("Home resource layout inputs must all be finite numbers");
  }
  if (contentWidth <= 0 || contentHeight <= 0 || syntheticPopoverHeight <= 0 || padding < 0) {
    throw new RangeError("Content and synthetic popover dimensions must be positive; padding cannot be negative");
  }

  const width = f32(contentWidth);
  const height = f32(contentHeight);
  const xAnchor = f32(anchorX);
  const yAnchor = f32(anchorY);
  const yOffset = f32(offset);
  const inset = f32(padding);
  if (![width, height, xAnchor, yAnchor, yOffset, inset, f32(syntheticPopoverHeight)].every(Number.isFinite)
      || width <= 0 || height <= 0 || inset < 0) {
    throw new RangeError("Home resource layout inputs must remain valid in binary32 precision");
  }
  const rootX = f32(Math.floor(xAnchor));
  const anchorWithOffset = f32(yAnchor + yOffset);
  if (!Number.isFinite(anchorWithOffset)) {
    throw new RangeError("Anchor plus offset must remain finite in binary32 precision");
  }
  const rootY = f32(Math.floor(anchorWithOffset));

  const twiceInset = f32(inset * f32(2));
  const fourInsets = f32(twiceInset * f32(2));
  const bubbleScaleX = f32(f32(width + fourInsets) / f32(HOME_RESOURCE_LAYOUT_SOURCE.bubbleExtent));
  const bubbleScaleY = f32(f32(height + fourInsets) / f32(HOME_RESOURCE_LAYOUT_SOURCE.bubbleExtent));
  const bubbleY = f32(-f32(twiceInset + f32(height / f32(2))));
  const contentY = f32(-f32(height + twiceInset));
  const wickY = f32(-f32(f32(height + fourInsets) + f32(HOME_RESOURCE_LAYOUT_SOURCE.wickTopGap)));
  const bubbleWidth = f32(bubbleScaleX * f32(HOME_RESOURCE_LAYOUT_SOURCE.bubbleExtent));
  const bubbleHeight = f32(bubbleScaleY * f32(HOME_RESOURCE_LAYOUT_SOURCE.bubbleExtent));
  const bubbleTopY = f32(bubbleY - f32(f32(HOME_RESOURCE_LAYOUT_SOURCE.bubbleHalfExtent) * bubbleScaleY));

  return {
    rootPosition: [rootX, rootY],
    displayLocalY: f32(syntheticPopoverHeight),
    fillInsets: [twiceInset, twiceInset, twiceInset, twiceInset],
    anchorStored: [xAnchor, yAnchor],
    layoutFlag: 0,
    contentPosition: [f32(-f32(width / f32(2))), contentY],
    bubblePosition: [0, bubbleY],
    wickPosition: [0, wickY],
    bubbleScaleSlots: [bubbleScaleX, 0, 0, bubbleScaleY],
    wickRotationMatrixSlots: [-1, 0, 0, -1],
    bubbleWidth,
    bubbleHeight,
    wickYRelativeToBubbleY: f32(wickY - bubbleY),
    bubbleGeometricTopY: bubbleTopY,
    wickYRelativeToBubbleGeometricTop: f32(wickY - bubbleTopY),
  };
}
