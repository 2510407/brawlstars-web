import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { skinSelectorPortraitArea } from '../../../src/ui/collection/skin-selector-portrait-area';
import { SKIN_SELECTOR_BUILD } from '../../../src/ui/collection/skin-selector-build';

test('the sibling viewer preserves its reference frustum while filling the larger authored mask', () => {
  const data = JSON.parse(readFileSync(new URL('../public' + SKIN_SELECTOR_BUILD.standard.path, new URL("../../", import.meta.url)), 'utf8'));
  const before = JSON.stringify(data), area = skinSelectorPortraitArea(data);
  assert.equal(area.reference[2] - area.reference[0], 100);
  assert.equal(area.reference[3] - area.reference[1], 100);
  assert(area.reference.every((value, index) => Math.abs(value - [-50, -50, 50, 50][index]) < 0.00001));
  assert(area.image[0] < -70 && area.image[1] < -50 && area.image[2] > 60 && area.image[3] > 70,
    'Clipping to the hidden placeholder would cut the actor off before the native sibling mask');
  assert.equal(JSON.stringify(data), before);
  const missingMask = structuredClone(data); missingMask.modifiers[1209] = 40;
  assert.throws(() => skinSelectorPortraitArea(missingMask), /mask is missing/);
});
