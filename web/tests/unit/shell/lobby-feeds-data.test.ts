import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { buffiesDisplayBounds } from '../../../src/ui/progression/buffies-geometry';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native';

const PACKAGE_PATH = new URL('../../../public/assets/native/lobby_routes/ui.json', import.meta.url);
const PACKAGE_FILE = fileURLToPath(PACKAGE_PATH);
const parseJson = (url: URL) => JSON.parse(readFileSync(url, 'utf8').replace(/^\uFEFF/, ''));
const REVIEW = parseJson(new URL('../../../../research/native/lobby-routes-inputs/export-binding-review.json', import.meta.url));
const INVENTORY = parseJson(new URL('../../../../research/native/lobby-routes-inputs/inventory.json', import.meta.url));
const SOURCE_SHA256 = '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812';
const ROOT_NAMES = ['popup_news', 'popup_news_tabs', 'esports_screen_area'] as const;
const ROOT_BINDINGS = {
  popup_news: ['bg', 'scroll_area', 'back_button', 'title_txt', 'button_close'],
  popup_news_tabs: ['bg', 'scroll_area', 'back_button', 'button_close', 'tab', 'tab_2', 'tab_3', 'notification_tab_1', 'notification_tab_2', 'notification_tab_3'],
  esports_screen_area: ['scroll_area'],
} as const;

function readPublishedPackage(): NativeData {
  assert.ok(existsSync(PACKAGE_FILE), `Published lobby_routes package is missing: ${PACKAGE_FILE}`);
  return JSON.parse(readFileSync(PACKAGE_PATH, 'utf8')) as NativeData;
}

function assertSvgReferencesResolve(svg: string) {
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'rendered SVG IDs must be unique');
  const idSet = new Set(ids);
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) {
    assert.ok(idSet.has(match[1]), `unresolved SVG reference #${match[1]}`);
  }
  assert.ok(!/NaN|Infinity/.test(svg));
}

test('published lobby feed package matches the reviewed source graph and real root bindings', () => {
  const data = readPublishedPackage();
  const review = REVIEW.reproduction;

  assert.equal(data.source.sourceSha256, SOURCE_SHA256);
  assert.equal(review.inputSceneSha256, SOURCE_SHA256);
  assert.equal(INVENTORY.sources.uiScene.sha256, SOURCE_SHA256);
  assert.equal(REVIEW.sourceHashesSha256['research/raw/sc/ui.sc'], SOURCE_SHA256);
  assert.deepEqual(data.source.unresolved, []);
  assert.equal(data.source.version, 6);

  const expectedExports = { popup_news: 31717, popup_news_tabs: 31722, esports_screen_area: 28255 };
  assert.deepEqual(data.exports, expectedExports);
  assert.deepEqual(INVENTORY.exports, expectedExports);
  assert.deepEqual(review.scriptResult.exports, expectedExports);
  assert.deepEqual(data.exports, Object.fromEntries(ROOT_NAMES.map(name => [name, expectedExports[name]])));

  const counts = {
    rootExports: Object.keys(data.exports).length,
    clips: Object.keys(data.clips).length,
    shapes: Object.keys(data.shapes).length,
    frameElements: Object.values(data.clips).reduce((sum, clip) => sum + clip.frames.reduce((frameSum, frame) => frameSum + frame.length, 0), 0),
    matrices: data.matrices.length,
    colors: data.colors.length,
  };
  assert.deepEqual(counts, { rootExports: 3, clips: 24, shapes: 18, frameElements: 1324, matrices: 149, colors: 21 });
  assert.deepEqual(counts, review.scriptResult.counts);
  assert.deepEqual(Object.keys(data.shapes).sort(), Object.keys(data.sprites ?? {}).sort(), 'every exported shape must have a raster');

  for (const root of ROOT_NAMES) {
    const id: number = data.exports[root];
    const clip: NativeData['clips'][number] = data.clips[id];
    assert.ok(clip, `${root} root clip exists`);
    assert.deepEqual(clip.names, ROOT_BINDINGS[root], `${root} direct native bindings`);
    const proof: { names: string[]; children: number[] } = review.namedChildren[String(id) + ` ${root}`];
    assert.deepEqual(proof.names, ROOT_BINDINGS[root], `${root} proof binding names`);
    assert.deepEqual(proof.children, clip.children, `${root} binding child IDs`);
    clip.children.forEach(child => assert.ok(data.clips[child] || data.shapes[child] || data.texts[child] || data.modifiers[child] !== undefined, `${root} child ${child} resolves`));
  }

  const esports = data.clips[data.exports.esports_screen_area];
  assert.deepEqual(esports.names, ['scroll_area']);
  assert.ok(!esports.names.includes('title_txt'), 'esports has no direct title_txt binding');
  assert.ok(!esports.names.some(name => name === 'tab' || name === 'tab_2' || name === 'tab_3'), 'esports has no direct tab bindings');
});

test('native feed bounds include empty text fields and produce positive scroll rectangles', () => {
  const data = readPublishedPackage();
  const native = new NativeUI(data);
  for (const root of ['popup_news', 'popup_news_tabs', 'esports_screen_area'] as const) {
    const described = native.describe(root, 1);
    const area = described.find(node => node.path === `${root}/scroll_area`);
    assert.ok(area, `${root} scroll_area exists at its direct named path`);
    assert.ok(data.texts[area.id], `${root} scroll_area is the authored empty native text field`);
    const [left, top, right, bottom] = buffiesDisplayBounds(data, area.id);
    assert.deepEqual([left, top, right, bottom], [data.texts[area.id].left, data.texts[area.id].top, data.texts[area.id].right, data.texts[area.id].bottom]);
    assert.ok(right > left && bottom > top, `${root} scroll_area bounds are positive`);
    assert.throws(() => native.sourceBounds(area.id), /Native geometry bounds are unresolved/, 'sourceBounds does not include empty text fields');
  }
});

test('NativeUI renders each real root at first and last frame with valid SVG references', () => {
  const data = readPublishedPackage();
  const native = new NativeUI(data);
  for (const root of ROOT_NAMES) {
    const clip = data.clips[data.exports[root]];
    const lastFrame = clip.frames.length - 1;
    for (const frame of new Set([0, lastFrame])) {
      const state: NativeState = { frames: new Map([[root, frame]]) };
      const svg = native.render(1136, 720, [{ name: root, x: 568, y: 360 }], state);
      assert.ok(svg.startsWith('<svg'), `${root} frame ${frame} renders`);
      assertSvgReferencesResolve(svg);
    }
  }
});

test('native news title text and named tab actions appear on their reviewed bindings', () => {
  const data = readPublishedPackage();
  const native = new NativeUI(data);
  const title = 'Reviewed NEWS title binding';
  const titleState: NativeState = { text: new Map([['popup_news/title_txt', title]]) };
  const titleSvg = native.render(1136, 720, [{ name: 'popup_news', x: 568, y: 360 }], titleState);
  assert.ok(titleSvg.includes(title));
  assertSvgReferencesResolve(titleSvg);

  const actions = new Map([
    ['popup_news_tabs/tab', 'category:news'],
    ['popup_news_tabs/tab_2', 'category:community'],
    ['popup_news_tabs/tab_3', 'category:esports'],
  ]);
  const tabsSvg = native.render(1136, 720, [{ name: 'popup_news_tabs', x: 568, y: 360 }], { actions });
  for (const [path, action] of actions) {
    assert.ok(tabsSvg.includes(`data-native-path="${path}"`), `${path} is rendered from the named native binding`);
    assert.ok(tabsSvg.includes(`data-action="${action}"`), `${path} action appears in rendered SVG`);
  }
  assertSvgReferencesResolve(tabsSvg);
});
