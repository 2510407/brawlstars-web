import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mapMakerGalleryHeader, mapMakerGalleryHeaderState, MAPMAKER_HEADER } from '../../../src/ui/mapmaker/mapmaker-gallery-header';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { viewport, type NativeAssets } from '../../../src/ui/shell/native-assets';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/ui.json', import.meta.url), 'utf8')) as NativeData;
const native = new NativeUI(data);
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8'));
const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-gallery-native/header-oracle/native-results.json', import.meta.url), 'utf8'));

test('both gallery edge transforms match all eight original ARM64 results', () => {
  assert.equal(oracle.status, 'passed');
  assert.equal(oracle.cases.length, 8);
  for (const entry of oracle.cases) {
    const name = entry.side === 'left' ? 'button_back' : 'button_home';
    const matrix = mapMakerGalleryHeaderState(native, entry.width).transforms!.get(`${MAPMAKER_HEADER.root}/${name}`)!;
    assert.deepEqual(matrix.slice(4), entry.position);
  }
});

test('custom gallery header preserves its authored children and uses both device edges', () => {
  const root = data.clips[data.exports[MAPMAKER_HEADER.root]];
  assert.deepEqual(root.names, ['header_bgr', 'button_back', 'button_home', 'button_leaderboards']);
  const original = JSON.stringify(data);
  for (const width of [1024, 1025, 1247, 1536]) {
    const state = mapMakerGalleryHeaderState(native, width);
    const back = state.transforms!.get(`${MAPMAKER_HEADER.root}/button_back`)!;
    const home = state.transforms!.get(`${MAPMAKER_HEADER.root}/button_home`)!;
    assert.equal(back[4] + width / 2, width % 2 ? 0.5 : 0);
    assert.equal(home[4] + width / 2, width - (width % 2 ? 0.5 : 1));
    assert.equal(back[5], 3);
    assert.equal(home[5], -1);
    assert.equal(state.actions!.get(`${MAPMAKER_HEADER.root}/button_back`), 'close');
    assert.equal(state.actions!.get(`${MAPMAKER_HEADER.root}/button_home`), 'lobby');
  }
  assert.equal(JSON.stringify(data), original);
});

test('gallery header renders at y zero without a fabricated title and fails on source drift', () => {
  const oldWidth = Reflect.get(globalThis, 'innerWidth'), oldHeight = Reflect.get(globalThis, 'innerHeight');
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 });
  try {
    const html = mapMakerGalleryHeader(native, { texts } as NativeAssets, viewport().width);
    assert.ok(html.includes(`translate(${viewport().width / 2} 0)`));
    assert.ok(html.includes('data-native-path="event_list_screen_header/button_leaderboards/txt"'));
    assert.ok(html.includes(texts.TID_BUTTON_LEADERBOARDS));
    assert.equal(html.includes('data-native-path="screen_header'), false);
    assert.equal(html.includes('title_txt'), false);
    assert.throws(() => mapMakerGalleryHeader(native, { texts: {} } as NativeAssets, viewport().width), /localization/);
    const changed = new NativeUI({ ...data, source: { ...data.source, sourceSha256: 'changed' } });
    assert.throws(() => mapMakerGalleryHeaderState(changed, 1024), /source or viewport/);
    for (const width of [0, -1, 1024.5, NaN]) assert.throws(() => mapMakerGalleryHeaderState(native, width), /source or viewport/);
  } finally {
    if (oldWidth === undefined) Reflect.deleteProperty(globalThis, 'innerWidth'); else Reflect.set(globalThis, 'innerWidth', oldWidth);
    if (oldHeight === undefined) Reflect.deleteProperty(globalThis, 'innerHeight'); else Reflect.set(globalThis, 'innerHeight', oldHeight);
  }
});
