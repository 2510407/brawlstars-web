import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { collectionHeader, nativeHeader } from '../../../src/ui/core/native-screens';
import { nativeHeaderTransforms } from '../../../src/ui/core/native-header-layout';
import { nativeViewport } from '../../../src/ui/core/native-viewport';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/ui.json', import.meta.url), 'utf8')) as NativeData;
const sourceTexts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;
const oracle = new Map([
  [1024, [-512, 3, 511, -1]],
  [1025, [-512, 3, 512, -1]],
  [1247, [-623, 3, 623, -1]],
  [1536, [-768, 3, 767, -1]],
]);

function withViewport<T>(width: number, height: number, callback: () => T): T {
  const descriptors = ['innerWidth', 'innerHeight'].map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: height });
  try { return callback(); }
  finally {
    for (const [index, key] of ['innerWidth', 'innerHeight'].entries()) {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

function placement(html: string, path: string, action: string) {
  const marker = `data-native-path="${path}" data-action="${action}"`;
  const end = html.indexOf(marker);
  assert.notEqual(end, -1, `${path} action node is rendered`);
  const matrices = [...html.slice(0, end).matchAll(/<g transform="matrix\(([^)]*)\)">/g)];
  const matrix = matrices.at(-1)?.[1];
  assert.ok(matrix, `${path} placement matrix is rendered`);
  const values = matrix.split(' ').map(Number);
  return values.slice(4, 6);
}

test('common native header renders source edge transforms, actions, and text without changing the graph', () => {
  assert.equal(graph.exports.screen_header, 32023);
  const originalMatrices = structuredClone(graph.matrices);
  for (const [width, positions] of oracle) {
    const ui = new NativeUI(graph);
    const sourceTransforms = nativeHeaderTransforms(ui, 'screen_header', width);
    assert.deepEqual(sourceTransforms.get('screen_header/button_back')?.slice(4, 6), positions.slice(0, 2), `source back oracle at width ${width}`);
    assert.deepEqual(sourceTransforms.get('screen_header/button_home')?.slice(4, 6), positions.slice(2, 4), `source home oracle at width ${width}`);
    const assets = Object.assign(Object.create(NativeAssets.prototype) as NativeAssets, { ui, texts: {} });
    const logicalWidth = nativeViewport(width, 576).width;
    const renderedTransforms = nativeHeaderTransforms(ui, 'screen_header', logicalWidth);
    const renderedBack = renderedTransforms.get('screen_header/button_back')!.slice(4, 6);
    const renderedHome = renderedTransforms.get('screen_header/button_home')!.slice(4, 6);
    const html = withViewport(width, 576, () => nativeHeader(assets, 'HEADER TITLE', 'HEADER SUBTITLE'));

    assert.deepEqual(placement(html, 'screen_header/button_back', 'close'), renderedBack, `Back position at logical width ${logicalWidth} (device width ${width})`);
    assert.deepEqual(placement(html, 'screen_header/button_home', 'lobby'), renderedHome, `Home position at logical width ${logicalWidth} (device width ${width})`);
    assert.ok(html.includes('>HEADER TITLE</tspan>'));
    assert.ok(html.includes('>HEADER SUBTITLE</tspan>'));
    assert.equal((html.match(/data-action="close"/g) ?? []).length, 1);
    assert.equal((html.match(/data-action="lobby"/g) ?? []).length, 1);
    assert.deepEqual(graph.matrices, originalMatrices);
  }
});

test('collection header keeps source controls while the section owns its count title', () => {
  const width = 1247, ui = new NativeUI(graph);
  const assets = Object.assign(Object.create(NativeAssets.prototype) as NativeAssets, { ui, texts: sourceTexts });
  const html = withViewport(width, 576, () => collectionHeader(assets, false));
  assert.deepEqual(placement(html, 'screen_header/button_back', 'close'), [-623, 3]);
  assert.deepEqual(placement(html, 'screen_header/button_home', 'lobby'), [623, -1]);
  assert.equal(html.includes('42/42'), false);
  assert.ok(html.includes(sourceTexts.TID_HERO_SORTING_TROPHIES));
  assert.ok(html.includes(`placeholder="${sourceTexts.TID_HERO_LIST_SEARCH}"`));
  const searchNode = ui.describe('screen_header', 3).find(node => node.path === 'screen_header/header_brawlers/button_search/input_field')!;
  const searchField = graph.texts[searchNode.id];
  assert.equal(searchField.font_size, 22);
  assert.ok(html.includes(`style="font-size:${searchField.font_size}px;color:rgba(255,255,255,1);text-align:left"`));
  assert.ok(html.includes('data-action="sort-brawlers"'));
  assert.ok(html.includes('data-action="reset-brawler-search"'));
});
