import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeHomeResourceLayout } from "../../../src/ui/lobby/home-resource-layout.ts";

interface FixtureCase {
  input: {
    contentWidth: number;
    contentHeight: number;
    syntheticPopoverHeight: number;
    anchor: [number, number];
    offset: number;
    mode: number;
  };
  result: {
    contentPosition: [number, number];
    popoverPosition: [number, number];
    bubblePosition: [number, number];
    wickPosition: [number, number];
    bubbleScaleSlots: [number, number, number, number];
    wickYRelativeToBubbleY: number;
    fillInsets: [number, number, number, number];
    anchorStored: [number, number];
    layoutFlag: number;
  };
  oracle: {
    bubbleScaleSlots: [number, number, number, number];
    wickRotationMatrixSlots: [number, number, number, number];
    bubbleLocalY: number;
    wickLocalY: number;
    popoverPositionAfterNativeFloor: [number, number];
    bubbleGeometricTopY: number;
    wickYRelativeToBubbleGeometricTop: number;
  };
}

const fixtureFile = new URL("../../../../research/native/home-resource-popover/layout/layout-fixtures.json", import.meta.url);
const fixtures = JSON.parse(readFileSync(fixtureFile, "utf8")) as { cases: FixtureCase[] };
const BUBBLE_EXTENT = 96;
const DEFAULT_PADDING = 16;

function equalTuple(actual: readonly number[], expected: readonly number[], label: string): void {
  assert.equal(actual.length, expected.length, `${label} length`);
  actual.forEach((value, index) => assert.equal(value, expected[index], `${label}[${index}]`));
}

test("mode 2 layout matches all five original native fixtures", () => {
  assert.equal(fixtures.cases.length, 5);
  for (const [index, fixture] of fixtures.cases.entries()) {
    assert.equal(fixture.input.mode, 2);
    const actual = computeHomeResourceLayout({
      contentWidth: fixture.input.contentWidth,
      contentHeight: fixture.input.contentHeight,
      anchorX: fixture.input.anchor[0],
      anchorY: fixture.input.anchor[1],
      offset: fixture.input.offset,
      padding: DEFAULT_PADDING,
      syntheticPopoverHeight: fixture.input.syntheticPopoverHeight,
    });
    const label = `fixture ${index + 1}`;

    for (const [name, value] of Object.entries({
      contentWidth: fixture.input.contentWidth,
      contentHeight: fixture.input.contentHeight,
      syntheticPopoverHeight: fixture.input.syntheticPopoverHeight,
      anchorX: fixture.input.anchor[0],
      anchorY: fixture.input.anchor[1],
      offset: fixture.input.offset,
    })) {
      assert.equal(Math.fround(value), value, `${label} ${name} is a binary32 value`);
    }
    equalTuple(actual.rootPosition, fixture.result.popoverPosition, `${label} root position`);
    assert.equal(actual.displayLocalY, Math.fround(fixture.input.syntheticPopoverHeight), `${label} display child Y`);
    equalTuple(actual.fillInsets, fixture.result.fillInsets, `${label} fill insets`);
    equalTuple(actual.anchorStored, fixture.result.anchorStored, `${label} stored anchor`);
    assert.equal(actual.layoutFlag, fixture.result.layoutFlag, `${label} layout flag`);
    equalTuple(actual.contentPosition, fixture.result.contentPosition, `${label} content position`);
    equalTuple(actual.bubblePosition, fixture.result.bubblePosition, `${label} bubble position`);
    equalTuple(actual.wickPosition, fixture.result.wickPosition, `${label} wick position`);
    equalTuple(actual.bubbleScaleSlots, fixture.result.bubbleScaleSlots, `${label} bubble scale slots`);
    equalTuple(actual.bubbleScaleSlots, fixture.oracle.bubbleScaleSlots, `${label} oracle bubble scale slots`);
    equalTuple(actual.wickRotationMatrixSlots, fixture.oracle.wickRotationMatrixSlots, `${label} wick rotation slots`);
    assert.equal(actual.bubblePosition[1], fixture.oracle.bubbleLocalY, `${label} oracle bubble Y`);
    assert.equal(actual.wickPosition[1], fixture.oracle.wickLocalY, `${label} oracle wick Y`);
    equalTuple(actual.rootPosition, fixture.oracle.popoverPositionAfterNativeFloor, `${label} oracle root position`);
    assert.equal(actual.wickYRelativeToBubbleY, fixture.result.wickYRelativeToBubbleY,
      `${label} wick relative to bubble`);
    assert.equal(actual.bubbleGeometricTopY, fixture.oracle.bubbleGeometricTopY, `${label} bubble top`);
    assert.equal(actual.wickYRelativeToBubbleGeometricTop,
      fixture.oracle.wickYRelativeToBubbleGeometricTop, `${label} wick relative to bubble top`);
    assert.equal(actual.wickYRelativeToBubbleGeometricTop, -1.5, `${label} cross-zero top gap`);
    assert.equal(actual.bubbleWidth,
      Math.fround(fixture.result.bubbleScaleSlots[0] * Math.fround(BUBBLE_EXTENT)), `${label} derived bubble width`);
    assert.equal(actual.bubbleHeight,
      Math.fround(fixture.result.bubbleScaleSlots[3] * Math.fround(BUBBLE_EXTENT)), `${label} derived bubble height`);
  }
});

test("rejects non-finite values and invalid dimensions before calculating", () => {
  const valid = {
    contentWidth: 40,
    contentHeight: 24,
    anchorX: -8.75,
    anchorY: 16.5,
    offset: -3,
    padding: 16,
    syntheticPopoverHeight: 144,
  };
  for (const key of Object.keys(valid) as (keyof typeof valid)[]) {
    assert.throws(() => computeHomeResourceLayout({ ...valid, [key]: Number.NaN }), RangeError, key);
    assert.throws(() => computeHomeResourceLayout({ ...valid, [key]: Number.POSITIVE_INFINITY }), RangeError, key);
  }
  for (const bad of [
    { contentWidth: 0 },
    { contentWidth: -1 },
    { contentHeight: 0 },
    { contentHeight: -1 },
    { syntheticPopoverHeight: 0 },
    { syntheticPopoverHeight: -1 },
    { padding: -1 },
  ]) {
    assert.throws(() => computeHomeResourceLayout({ ...valid, ...bad }), RangeError);
  }
});
