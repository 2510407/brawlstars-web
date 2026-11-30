import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { mapMakerPaletteBounds, mapMakerPaletteViewport } from '../../../src/ui/mapmaker/mapmaker-palette-layout';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/ui.json', import.meta.url), 'utf8')) as NativeData;
const native = new NativeUI(data);
const composition = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-palette-native/composition/results.json', import.meta.url), 'utf8'));

test('palette slots use the constructor pose and include the authored empty spacer', () => {
  for (const root of ['map_editor_tile_button', 'map_editor_remove_button']) {
    const expected = composition.exports[root].buttonFrames.find((frame: { frame: number }) => frame.frame === 1).visibleArtAndTextUnionInExportCoordinates;
    assert.deepEqual(mapMakerPaletteBounds(native, root), expected);
    const bounds = mapMakerPaletteBounds(native, root);
    assert.equal(bounds[2] - bounds[0], 100);
  }
  assert.deepEqual(mapMakerPaletteBounds(native, 'map_editor_remove_button'), [-50, -45, 50, 45]);
  assert.notDeepEqual(mapMakerPaletteBounds(native, 'map_editor_remove_button'), native.sourceBounds(data.exports.map_editor_remove_button), 'visual frame-zero art does not replace the constructor width');
});

test('Remove is attached to the screen and ordinary tiles have a separate scroll origin', () => {
  assert.deepEqual(mapMakerPaletteViewport(native, 576), { left: 100, top: 440, height: 130, removeX: 50, removeY: 505 });
  assert.equal(mapMakerPaletteViewport(native, 720).removeY, 649);
  assert.equal(mapMakerPaletteViewport(native, 720).top, 584);
  for (const height of [0, NaN, -1]) assert.throws(() => mapMakerPaletteViewport(native, height), /source or viewport/);
  assert.throws(() => mapMakerPaletteBounds(native, 'missing'), /export is missing/);
  const wrong = new NativeUI({ ...data, source: { ...data.source, sourceSha256: 'changed' } });
  assert.throws(() => mapMakerPaletteViewport(wrong, 576), /source or viewport/);
});
