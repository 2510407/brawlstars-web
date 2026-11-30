import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData } from '../../../src/game/core/types';
import { ProfileStore } from '../../../src/platform/profile/profile';
import type { NativeData } from '../../../src/ui/core/native';
import { NativeUI } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { NativeDefinitionPool, nativeDefinitionStore } from '../../../src/ui/core/native-definitions';
import { nativeBrawlerCard } from '../../../src/ui/core/native-screens';

const read = (name: string) => JSON.parse(readFileSync(new URL('../public/assets/' + name, new URL("../../", import.meta.url)), 'utf8'));
const collectionGraph = read('native/current_collection/ui.json') as NativeData;
const game = read('game-data.json') as GameData;
const profile = new ProfileStore();

function resolved(svg: string) {
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const set = new Set(ids);
  assert.equal(set.size, ids.length, 'Definition IDs remain unique');
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) assert.ok(set.has(match[1]), `Unresolved reference: ${match[1]}`);
}

function sliceGraph(): NativeData {
  return {
    source: { sourceSha256: 'production-nine-slice-test', version: 1, unresolved: [] },
    exports: { root: 1 },
    clips: {
      1: { children: [2], names: ['panel'], blending: [0], frames: [[[0, 1, 0]]], labels: {}, fps: 0, scalingGrid: null },
      2: { children: [3], names: ['paint'], blending: [0], frames: [[[0, 0, 0]]], labels: {}, fps: 0, scalingGrid: { left: 2, top: 2, right: 8, bottom: 8 } },
    },
    shapes: { 3: [{ texture: 0, vertices: [[0, 0, 0, 0], [10, 0, 65535, 0], [10, 10, 65535, 65535], [0, 10, 0, 65535]] }] },
    texts: {}, modifiers: {},
    matrices: [[1, 0, 0, 1, 0, 0], [2, 0, 0, 2, 0, 0]],
    colors: [[1, 1, 1, 1, 0, 0, 0]],
    textures: {}, sprites: { 3: { path: '/panel.png', x: 0, y: 0, width: 10, height: 10 } },
  };
}

function renderSlice(data: NativeData, pool: NativeDefinitionPool, actions = new Map<string, string>()) {
  return new NativeUI(data).render(20, 20, [{ name: 'root', x: 0, y: 0 }], { definitions: pool, actions });
}

test('current collection cards populate and reuse the production nine-slice pool', () => {
  const before = JSON.stringify(collectionGraph);
  const native = new NativeUI(collectionGraph), pool = new NativeDefinitionPool();
  const assets = { brawlerSelector: native, state: NativeAssets.prototype.state, texts: {} } as unknown as NativeAssets;
  const nita = game.roster.find(brawler => brawler.id === 'nita')!;
  const colt = game.roster.find(brawler => brawler.id === 'colt')!;
  const first = nativeBrawlerCard(assets, nita, profile, '/assets/portraits/nita.png', 'shelly', pool);
  const firstBatch = nativeDefinitionStore(pool);
  assert.match(firstBatch, /<pattern id="native-shared-\d+-\d+-\d+-\d+"/);
  const afterFirst = pool.size;
  assert.ok(afterFirst > 0);

  const second = nativeBrawlerCard(assets, colt, profile, '/assets/portraits/colt.png', 'shelly', pool);
  const secondBatch = nativeDefinitionStore(pool);
  assert.ok(pool.size - afterFirst < afterFirst, 'The next collection card reuses existing artwork leaves');
  assert.match(secondBatch, /<defs><\/defs>/, 'Reused slices do not enqueue duplicate definitions');
  assert.doesNotMatch(secondBatch, /<pattern\b|<g id=/);
  resolved(firstBatch + first + second);
  assert.equal(JSON.stringify(collectionGraph), before, 'Rendering leaves the source collection graph immutable');
});

test('a scaled panel keeps its outer action local while sharing only its slice artwork', () => {
  const data = sliceGraph(), pool = new NativeDefinitionPool();
  const svg = renderSlice(data, pool, new Map([['root/panel', 'activate-panel']]));
  const definitions = nativeDefinitionStore(pool);
  assert.match(svg, /data-action="activate-panel" role="button"/);
  assert.match(svg, /fill="url\(#native-shared-\d+-\d+-\d+-\d+\)"/);
  assert.match(definitions, /<pattern id="native-shared-\d+-\d+-\d+-\d+"/);
  assert.doesNotMatch(definitions, /data-action=/, 'Interactive ownership never moves into shared defs');
  resolved(definitions + svg);
});

test('descendant actions and local masks fall back to scene-local slice definitions', () => {
  const data = sliceGraph(), pool = new NativeDefinitionPool();
  const svg = renderSlice(data, pool, new Map([['root/panel/paint', 'activate-paint']]));
  assert.match(svg, /data-action="activate-paint" role="button"/);
  assert.match(svg, /<pattern id="sc-\d+-slice-0-0-0"/);
  assert.equal(pool.size, 1, 'Only the independent leaf artwork can be pooled; the actionable slice stays local');
  assert.doesNotMatch(nativeDefinitionStore(pool), /<pattern\b/, 'The pool does not receive the actionable slice');

  const maskPool = new NativeDefinitionPool();
  assert.equal(maskPool.defineSlice('<g mask="url(#owner-mask)"><rect/></g>',
    { source: [0, 2, 8, 10], dest: [0, 4, 16, 20] },
    { source: [0, 2, 8, 10], dest: [0, 4, 16, 20] }), null);
  assert.equal(maskPool.size, 0, 'An unresolved owner-local mask reference prevents pooling');
  const axis = { source: [0, 2, 8, 10], dest: [0, 4, 16, 20] };
  assert.equal(maskPool.defineSlice('<use href = "#owner-local"/>', axis, axis), null);
  assert.equal(maskPool.defineSlice('<rect filter="URL( #owner-local )"/>', axis, axis), null);
});

test('definitions stay isolated across pools and pending definitions flush once before disposal', () => {
  const data = sliceGraph(), firstPool = new NativeDefinitionPool(), secondPool = new NativeDefinitionPool();
  const first = renderSlice(data, firstPool), second = renderSlice(data, secondPool);
  assert.notEqual(firstPool.prefix, secondPool.prefix);
  const firstDefs = nativeDefinitionStore(firstPool), secondDefs = nativeDefinitionStore(secondPool);
  assert.ok(first.includes(firstPool.prefix));
  assert.ok(second.includes(secondPool.prefix));
  assert.ok(!first.includes(secondPool.prefix));
  assert.ok(!second.includes(firstPool.prefix));
  assert.match(firstDefs, new RegExp(firstPool.prefix));
  assert.match(secondDefs, new RegExp(secondPool.prefix));
  resolved(firstDefs + first);
  resolved(secondDefs + second);
  assert.equal(nativeDefinitionStore(firstPool).match(/id="/g)?.length ?? 0, 0, 'Flushed definitions are not emitted again');
  firstPool.dispose();
  assert.equal(firstPool.size, 0);
  assert.throws(() => firstPool.takePending(), /disposed/);
  assert.throws(() => firstPool.defineSlice('<rect/>',
    { source: [0, 2, 8, 10], dest: [0, 4, 16, 20] },
    { source: [0, 2, 8, 10], dest: [0, 4, 16, 20] }), /disposed/);
});
