import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { layoutMapMakerCards } from '../../../src/ui/mapmaker/mapmaker-gallery-layout';
import { mapMakerGalleryViewport } from '../../../src/ui/mapmaker/mapmaker-chrome';
import { NativeUI } from '../../../src/ui/core/native';

const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-gallery-native/flow-oracle/native-results.json', import.meta.url), 'utf8'));

test('rectangular gallery flow matches every original ARM64 fixture', () => {
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.cases.length, 13);
  for (const fixture of oracle.cases) {
    const result = layoutMapMakerCards(fixture.dimensions, fixture.viewportHeight, fixture.leftInset, fixture.headerExtent);
    assert.deepEqual(result.positions.map(position => [position.x, position.y]), fixture.positions, fixture.name);
    assert.deepEqual(result.extent, fixture.extent, fixture.name);
    assert.deepEqual(result.size, fixture.size, fixture.name);
  }
});

test('gallery rejects invalid dimensions before returning a partial layout', () => {
  for (const height of [0, -1, Infinity, NaN]) assert.throws(() => layoutMapMakerCards([[1, 1]], height));
  for (const size of [[0, 1], [1, NaN], [1, -1]]) assert.throws(() => layoutMapMakerCards([size as [number, number]], 466));
  assert.throws(() => layoutMapMakerCards([[1, 1]], 466, Infinity));
});

test('gallery viewport reads the actual scroll field and follows logical height', () => {
  const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/ui.json', import.meta.url), 'utf8'));
  const native = new NativeUI(data);
  assert.deepEqual(mapMakerGalleryViewport(native, 576), { top: 59, height: 466 });
  assert.deepEqual(mapMakerGalleryViewport(native, 800), { top: 59, height: 690 });
  assert.throws(() => mapMakerGalleryViewport(native, -1));
  delete data.texts[44315];
  assert.throws(() => mapMakerGalleryViewport(new NativeUI(data), 576));
});
