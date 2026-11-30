import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeLoading } from '../../../src/ui/loading/native-loading';
import { loadingArtworkProjection, loadingArtworkRoot } from '../../../src/ui/loading/themed-loading-canvas';

function graph(name = 'loading_frogs') {
  return JSON.parse(readFileSync(new URL(`../public/assets/native/${name}/ui.json`, new URL("../../", import.meta.url)), 'utf8')) as NativeData;
}

test('GPU loading isolates only the source illustration, retaining logo and progress in SVG', () => {
  const native = new NativeUI(graph()), assets = { loading: native, state: NativeAssets.prototype.state } as NativeAssets;
  assert.equal(loadingArtworkRoot(native), 4);
  const html = nativeLoading(assets, 50, 1600, 900, undefined, true);
  assert.ok(!html.includes('data-native-path="loading_screen/@0"'));
  assert.ok(html.includes('data-native-path="loading_screen/logo_EN"'));
  assert.ok(html.includes('data-native-path="loading_screen/loading_bar/progress_bar"'));
  assert.ok(html.includes('>50%</tspan>'));
});

test('loading GPU binding rejects other themes and altered first-child placement', () => {
  assert.throws(() => loadingArtworkRoot(new NativeUI(graph('loading'))), /source binding/);
  const data = graph(), root = data.clips[data.exports.loading_screen];
  data.matrices[root.frames[0][0][1]][4] += 1;
  assert.throws(() => loadingArtworkRoot(new NativeUI(data)), /source binding/);
});

test('GPU loading uses native logical centering without a cover factor and caps only backing DPR', () => {
  assert.deepEqual(loadingArtworkProjection(1600, 900, 1), { width: 1600, height: 900, matrix: [1.5625, 0, 0, 1.5625, 800, 450] });
  assert.deepEqual(loadingArtworkProjection(1600, 900, 3), { width: 3200, height: 1800, matrix: [3.125, 0, 0, 3.125, 1600, 900] });
  const wide = loadingArtworkProjection(2400, 900, 1);
  assert.equal(wide.matrix[0], 1.5625);
  assert.equal(wide.matrix[4], 1200);
  assert.throws(() => loadingArtworkProjection(1600, 900, 0), /pixel ratio/);
});

test('optional GPU allocation failure keeps SVG startup available and closes the decoded original', async () => {
  const { ThemedLoadingCanvas } = await import('../../../src/ui/loading/themed-loading-canvas');
  const native = new NativeUI(graph()), texture = native.data.textures[0];
  const previous = { fetch: globalThis.fetch, bitmap: globalThis.createImageBitmap, document: globalThis.document };
  let closed = 0;
  globalThis.fetch = async () => new Response(readFileSync(new URL('../public' + texture.path, new URL("../../", import.meta.url))));
  globalThis.createImageBitmap = async () => ({ width: texture.width, height: texture.height, close: () => closed++ } as ImageBitmap);
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: {
    createElement: () => ({ setAttribute() {}, dataset: {}, style: {}, addEventListener() {}, getContext: () => null }),
  } });
  try {
    assert.equal(await ThemedLoadingCanvas.create(native), null);
    assert.equal(closed, 1);
    globalThis.fetch = async () => new Response('{}');
    await assert.rejects(ThemedLoadingCanvas.create(native), /loading artwork could not be loaded/);
  } finally {
    globalThis.fetch = previous.fetch; globalThis.createImageBitmap = previous.bitmap;
    if (previous.document === undefined) Reflect.deleteProperty(globalThis, 'document');
    else Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: previous.document });
  }
});
