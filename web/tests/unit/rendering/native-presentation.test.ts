import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { compileNativeLoop } from '../../../src/ui/core/native-motion';
import { collectionTrophyFrame, collectionTrophyProgress, collectionTrophyPresentation } from '../../../src/ui/progression/native-trophy-tier';
import { COLLECTION_TROPHY_MILESTONES } from '../../../src/ui/collection/collection-trophy-milestones';
import { nativeLoading, nativeLoadingLayout } from '../../../src/ui/loading/native-loading';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../public/assets/native/${name}/ui.json`, new URL("../../", import.meta.url)), 'utf8')) as NativeData;

test('background loop samples every source matrix/color, preserving its 600 frames and 60Hz timing', () => {
  const data = read('background_basic'), native = new NativeUI(data);
  const entry = native.describe('bgr', 1).find(entry => data.clips[entry.id]?.frames.length > 1)!;
  const clip = data.clips[entry.id], tracks = compileNativeLoop(data, entry.id, {});
  assert.equal(clip.frames.length, 600); assert.equal(clip.fps, 60);
  clip.frames.forEach((frame, time) => frame.forEach((element, index) => {
    assert.equal(tracks[index].samples[time].transform, `matrix(${data.matrices[element[1]].join(' ')})`);
    assert.equal(tracks[index].samples[time].color, element[2]);
  }));
  const svg = native.render(1136, 720, [{ name: 'bgr', x: 568, y: 360 }], { loops: new Map(native.describe('bgr', 1).filter(entry => data.clips[entry.id]?.frames.length > 1).map(entry => [entry.path, {}])) });
  assert.equal([...svg.matchAll(/data-native-motion=/g)].length, 432);
  assert.throws(() => compileNativeLoop(data, entry.id, { first: -1 }), /interval/);
  assert.throws(() => native.render(100, 100, [{ name: 'bgr', x: 0, y: 0 }], { frames: new Map([[entry.path, 0]]), loops: new Map([[entry.path, {}]]) }), /static and animated/);
});

test('baked decorative loops retain all nine-slice frames and unique definitions; reject interactive baking', () => {
  const native = new NativeUI(read('brawler_collection'));
  const loops = new Map([['brawler_list/selected_frame', { bake: true }]]);
  const svg = native.render(270, 170, [{ name: 'brawler_list', x: 110, y: 75 }], { loops });
  assert.equal([...svg.matchAll(/data-native-motion=/g)].length, 20);
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\)]+)/g)) assert.ok(ids.includes(match[1]), match[1]);
  assert.throws(() => native.render(270, 170, [{ name: 'brawler_list', x: 0, y: 0 }], { loops, actions: new Map([['brawler_list/selected_frame', 'select']]) }), /Interactive/);
});

test('collection bars follow native integer trophy scaling instead of a fixed showcase frame', () => {
  for (const [trophies, expected] of [[0, 0], [1, 0], [10, 0], [11, 1], [250, 24], [500, 49], [999, 98], [1000, 0], [1250, 24], [1999, 98], [2000, 0], [5000, 0]]) assert.equal(collectionTrophyFrame(trophies, 100), expected);
  assert.throws(() => collectionTrophyFrame(NaN, 100), /invalid/);
  assert.throws(() => collectionTrophyFrame(10, 1), /invalid/);
});

test('collection progress uses the measured ARM64 remainder at thousand boundaries', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/brawler-selector-audit/current-owner/trophy-card/remainder-oracle.json', import.meta.url), 'utf8')) as { status: string; cases: { trophies: number; remainder: number }[] };
  assert.equal(oracle.status, 'passed');
  for (const { trophies, remainder } of oracle.cases.filter(c => c.trophies >= 0)) {
    assert.equal(collectionTrophyProgress(trophies), remainder);
    for (const frameCount of [2, 41, 100, 101]) {
      assert.equal(collectionTrophyFrame(trophies, frameCount), Math.trunc(remainder * (frameCount - 1) / 1000), `${trophies}, ${frameCount}`);
    }
  }
});

test('static milestone indices drive clamped collection emblems and prestige counts', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/brawler-selector-audit/current-owner/trophy-card/milestone-oracle.json', import.meta.url), 'utf8')) as { status: string; cases: {position: string; progress: number; actualIndex: number}[] };
  assert.equal(oracle.status, 'passed-bounded-milestone-lookup');
  const boundaries = oracle.cases.filter(c => ['below', 'exact', 'above'].includes(c.position));
  assert.equal(boundaries.length, 162);
  for (const fixture of boundaries) {
    const actual = collectionTrophyPresentation(fixture.progress, 7);
    assert.equal(actual.emblemFrame, Math.min(6, Math.max(0, fixture.actualIndex + 1)));
    assert.equal(actual.prestigeCount, fixture.actualIndex - 2);
  }
  assert.deepEqual(collectionTrophyPresentation(0, 7), { progress: 0, emblemFrame: 0, prestigeCount: -3 });
  for (const {threshold, index} of COLLECTION_TROPHY_MILESTONES) {
    const before = collectionTrophyPresentation(threshold - 1, 7);
    const at = collectionTrophyPresentation(threshold, 7);
    assert.equal(before.emblemFrame, Math.min(6, index));
    assert.equal(at.emblemFrame, Math.min(6, index + 1));
    assert.equal(at.prestigeCount, index - 2);
  }
  assert.equal(collectionTrophyPresentation(52000, 7).prestigeCount, 51, 'static table has a final row; do not extrapolate missing milestones');
  assert.throws(() => collectionTrophyPresentation(1, 0), /invalid/);
});

test('native loading selects one logo, hides login variants, and uses source progress frames', () => {
  const loading = new NativeUI(read('loading'));
  const assets = { loading, state: NativeAssets.prototype.state } as NativeAssets;
  for (const progress of [0, 50, 100]) {
    const html = nativeLoading(assets, progress, 1440, 900);
    assert.ok(html.includes(`aria-valuenow="${progress}"`));
    assert.ok(html.includes(`>${progress}%</tspan>`));
    assert.ok(!html.includes('data-native-path="loading_screen/logo_KR"'));
    assert.ok(!html.includes('data-native-path="loading_screen/supercell_id"'));
    assert.ok(!html.includes('loading-track'));
    assert.ok(!/NaN|Infinity/.test(html));
  }
  assert.throws(() => nativeLoading(assets, NaN, 100, 100), /finite/);
});

test('Thunderfrogs loading retains its source hierarchy and logical stage scale', () => {
  const loading = new NativeUI(read('loading_frogs'));
  const assets = { loading, state: NativeAssets.prototype.state } as NativeAssets;
  const state = assets.state(loading, 'loading_screen');
  state.hidden.add('loading_screen/loading_bar/progress_bar/spinner');
  state.frames.set('loading_screen/loading_bar/progress_bar', 40);
  const layout = nativeLoadingLayout(loading, state, 1600, 900);
  assert.deepEqual(layout.view, { width: 1024, height: 576, scale: 1.5625 });
  assert.deepEqual([layout.x, layout.y], [512, 288]);
  assert.deepEqual(layout.bar, [1, 0, 0, 1, 0, 78.95]);
  assert.ok(layout.measuredBarHeight > 90, 'measurement must include the original empty percentage TextField rectangle');
  const html = nativeLoading(assets, 40, 1600, 900);
  assert.equal([...html.matchAll(/<svg /g)].length, 1);
  assert.ok(html.includes('viewBox="0 0 1024 576"'));
  assert.ok(html.includes('data-native-path="loading_screen/logo_EN"'));
  assert.ok(html.includes('data-native-path="loading_screen/loading_bar/text"'));
});

test('loading bar clamps its authored placement for explicit safe-area inputs', () => {
  const loading = new NativeUI(read('loading_frogs')), assets = { loading, state: NativeAssets.prototype.state } as NativeAssets;
  const state = assets.state(loading, 'loading_screen'); state.hidden.add('loading_screen/loading_bar/progress_bar/spinner');
  const plain = nativeLoadingLayout(loading, state, 1600, 900);
  const inset = nativeLoadingLayout(loading, state, 1600, 900, { left: 0, right: 0, top: 100, bottom: 100 });
  assert.equal(inset.y, 224);
  assert.equal(inset.bar[5], inset.view.height - 128 - 2 * inset.measuredBarHeight - inset.y);
  assert.ok(inset.bar[5] < plain.bar[5]);
  assert.throws(() => nativeLoadingLayout(loading, state, 1600, 900, { left: 0, right: 0, top: -1, bottom: 0 }), /insets/);
});
