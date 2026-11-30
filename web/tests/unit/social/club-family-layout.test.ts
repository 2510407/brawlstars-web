import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { computeClubFamilyLayout } from '../../../src/ui/social/club-family-layout';

const fixture = JSON.parse(readFileSync(new URL('../../../../research/native/club-family-popover/layout-fixtures.json', import.meta.url), 'utf8'));
const sameF32 = (actual: number, expected: number) => assert.equal(Math.fround(actual), Math.fround(expected));

test('club/family mode-0 layout matches native replay fixtures at binary32 precision', () => {
  assert.equal(fixture.elfSha256, 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74');
  assert.equal(fixture.graphSha256, '79edeb5f69a5c13dcffd48f36437c4a4bf7e67b96e8be6db00939f3068a99f8f');
  assert.equal(fixture.capture.capturedFunctionBytes, 6684);
  assert.equal(fixture.capture.capturedFunctionCount, 9);
  for (const c of fixture.cases) {
    const layout = computeClubFamilyLayout(c.input);
    for (const key of ['rootPosition', 'bubblePosition', 'contentPosition', 'wickPosition', 'displayPosition', 'bubbleScaleSlots', 'wickRotationMatrixSlots'] as const) {
      assert.equal(layout[key].length, c.replay[key].length, key);
      layout[key].forEach((value, i) => sameF32(value, c.replay[key][i]));
    }
    sameF32(layout.bubbleWidth, c.oracle.bubbleWidth);
    sameF32(layout.bubbleHeight, c.oracle.bubbleHeight);
    sameF32(layout.bubbleGeometricTopY, c.oracle.bubbleGeometricTopY);
  }
});

test('club/family layout rejects invalid dimensions and values outside binary32 range', () => {
  const valid = { contentWidth: 120, contentHeight: 40, anchorX: 0, anchorY: 0 };
  assert.throws(() => computeClubFamilyLayout({ ...valid, contentWidth: 0 }), RangeError);
  assert.throws(() => computeClubFamilyLayout({ ...valid, contentHeight: -1 }), RangeError);
  assert.throws(() => computeClubFamilyLayout({ ...valid, anchorX: Number.NaN }), RangeError);
  assert.throws(() => computeClubFamilyLayout({ ...valid, offset: Number.POSITIVE_INFINITY }), RangeError);
  assert.throws(() => computeClubFamilyLayout({ ...valid, anchorY: Number.MAX_VALUE }), RangeError);
});
