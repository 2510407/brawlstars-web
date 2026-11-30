import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import type { NativeAssets } from '../../../src/ui/shell/native-assets';
import { CURRENT_COLLECTION_BUILD } from '../../../src/ui/collection/current-collection-build';
import { COLLECTION_LAYOUT } from '../../../src/ui/collection/current-collection-layout';
import {
  COLLECTION_SECTION_HEADER_SOURCE,
  collectionSectionHeader,
  collectionSectionHeaderBackgroundWidth,
  collectionSectionHeaderSafeLeftOrigin,
  collectionSectionHeaderPosition,
  formatCollectionSectionHeader,
} from '../../../src/ui/collection/collection-section-header';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/current_collection/ui.json', import.meta.url), 'utf8'));
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;

test('separator 425 position keeps the native type-2 section origin and header y equation', () => {
  assert.equal(COLLECTION_LAYOUT.tile_top, 100);
  assert.equal(COLLECTION_LAYOUT.header_offset, 27);
  assert.equal(collectionSectionHeaderSafeLeftOrigin(0, 1.5625), 0);
  assert.equal(collectionSectionHeaderSafeLeftOrigin(12, 1.5), 8);
  assert.deepEqual(collectionSectionHeaderPosition(0), { x: 0, y: 73 });
  assert.deepEqual(collectionSectionHeaderPosition(61.5), { x: 61.5, y: 73 });
  assert.throws(() => collectionSectionHeaderPosition(Number.NaN));
  assert.throws(() => collectionSectionHeaderPosition(Number.POSITIVE_INFINITY));
  assert.throws(() => collectionSectionHeaderSafeLeftOrigin(-1, 1));
  assert.throws(() => collectionSectionHeaderSafeLeftOrigin(0, 0));
});

test('separator 425 uses the source title localization with caller-provided section counts', () => {
  assert.equal(texts.TID_HERO_LIST_LABEL_NEW, 'BRAWLERS <c53C5F7><COUNT>/<TOTAL></c>');
  assert.equal(formatCollectionSectionHeader(texts, 111, 111), 'BRAWLERS <c53C5F7>111/111</c>');
  assert.equal(formatCollectionSectionHeader(texts, 43, 109), 'BRAWLERS <c53C5F7>43/109</c>');
  assert.throws(() => formatCollectionSectionHeader(texts, -1, 1));
  assert.throws(() => formatCollectionSectionHeader(texts, 2, 1));
});

test('separator 425 background follows the native section width and keeps zero visible items bounded', () => {
  assert.equal(collectionSectionHeaderBackgroundWidth(111, 3), 9270);
  assert.equal(collectionSectionHeaderBackgroundWidth(1, 3), 234);
  assert.equal(collectionSectionHeaderBackgroundWidth(0, 3), 0);
  assert.throws(() => collectionSectionHeaderBackgroundWidth(-1, 3));
  assert.throws(() => collectionSectionHeaderBackgroundWidth(1, 0));
});

test('separator 425 is the pinned SC prefab with its authored text and icon slots', () => {
  assert.equal(COLLECTION_SECTION_HEADER_SOURCE.root, 'separator_brawlers_class');
  assert.equal(COLLECTION_SECTION_HEADER_SOURCE.rootId, 425);
  assert.equal(COLLECTION_SECTION_HEADER_SOURCE.sourceSha256, CURRENT_COLLECTION_BUILD.sourceSha256);
  assert.equal(graph.source.sourceSha256, COLLECTION_SECTION_HEADER_SOURCE.sourceSha256);
  assert.equal(graph.exports.separator_brawlers_class, COLLECTION_SECTION_HEADER_SOURCE.rootId);

  const native = new NativeUI(graph);
  const described = native.describe(COLLECTION_SECTION_HEADER_SOURCE.root, 1);
  assert.deepEqual(described.slice(1).map(entry => entry.path), [
    'separator_brawlers_class/bg',
    'separator_brawlers_class/txt',
    'separator_brawlers_class/margin',
    'separator_brawlers_class/icon_brawler_class',
  ]);
  const textId = graph.clips[425].children[1];
  const field = graph.texts[textId];
  assert.equal(field.font_name, 'Lilita One');
  assert.equal(field.font_size, 20);
  assert.equal(field.font_color, 0xffffffff);
  assert.deepEqual([field.left, field.top, field.right, field.bottom], [-2, -2, 569, 25]);
  assert.deepEqual(native.sourceBounds(425).map((value: number) => Number(value.toFixed(3))), [0.361, -14.823, 735.739, 12.408]);
  assert.deepEqual(Object.keys(graph.clips[424].labels), ['tank', 'marksman', 'support', 'damage', 'assassin', 'controller', 'artillery']);
});

test('separator 425 renders with caller x and source text without mutating its graph', () => {
  const native = new NativeUI(graph);
  const state = () => ({
    loops: new Map(), hidden: new Set<string>(), frames: new Map(), text: new Map<string, string>(),
    actions: new Map(), images: new Map(), transforms: new Map(),
  });
  const assets = {
    collection: native,
    texts,
    state: () => state(),
  } as unknown as NativeAssets;
  const previousWidth = (globalThis as { innerWidth?: number }).innerWidth;
  const previousHeight = (globalThis as { innerHeight?: number }).innerHeight;
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 900 });
  try {
    const before = JSON.stringify(graph);
    const html = collectionSectionHeader(assets, 37.5, 111, 111);
    assert.match(html, /class="native-header native-collection-section-header"/);
    assert.match(html, /data-native-section-x="37\.5"/);
    assert.ok(html.includes('BRAWLERS'));
    assert.ok(html.includes('111/111'));
    assert.match(html, /viewBox="0 0 9270 94"/);
    assert.match(html, /data-section-background-width="9270"/);
    assert.equal(JSON.stringify(graph), before);
  } finally {
    if (previousWidth === undefined) delete (globalThis as { innerWidth?: number }).innerWidth;
    else Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: previousWidth });
    if (previousHeight === undefined) delete (globalThis as { innerHeight?: number }).innerHeight;
    else Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: previousHeight });
  }
});
