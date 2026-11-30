import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { buddyBrawlerCard, buddyBrawlerCardState, buddyPortraitRect, BUDDY_CARD_ROOTS } from '../../../src/ui/collection/brawler-selector-card';

const scene = JSON.parse(readFileSync('../research/native/brawler-selector-assets/buddy/frames/scene.json', 'utf8'));
const graph: NativeData = {
  source: { sourceSha256: scene.sourceSha256, version: scene.nativeVersion, unresolved: [] },
  exports: scene.exports, clips: scene.clips, shapes: Object.fromEntries(Object.entries(scene.shapes).map(([id, shape]) => [id, (shape as { commands: unknown }).commands])) as NativeData['shapes'],
  texts: scene.texts, modifiers: scene.modifiers, matrices: scene.matrices, colors: scene.colors,
  textures: Object.fromEntries(Object.entries(scene.atlases).map(([id, atlas]) => [id, atlas])) as NativeData['textures'],
};
const native = new NativeUI(graph);
const base = { kind: 'collection' as const, name: 'Shelly', portrait: 'data:image/png;base64,AA==', rarityFrame: 0, trophies: 23, power: 1, selected: false };

test('Buddy portrait uses the authored field and frame placement, rather than a shared legacy rectangle', () => {
  const rect = buddyPortraitRect(native, 'brawler_list');
  assert.equal(rect.x, -200);
  assert.equal(rect.y, -133.90000915527344);
  assert.equal(rect.width, 369);
  assert.equal(rect.height, 267);
  const state = buddyBrawlerCardState(native, base);
  assert.deepEqual(state.images?.get('brawler_list/image_ph/image_ph'), { href: base.portrait, ...rect });
  assert.equal(state.text?.get('brawler_list/score_container/progress_txt'), '23');
  assert.equal(state.text?.get('brawler_list/buddy/level/txt'), '1');
  assert.ok(state.hidden?.has('brawler_list/score_container_season'));
  assert.ok(state.hidden?.has('brawler_list/upgrade_cost'));
});

test('source-qualified variants render their own branches without mutating shared graphs', () => {
  const before = JSON.stringify(graph);
  for (const kind of Object.keys(BUDDY_CARD_ROOTS) as (keyof typeof BUDDY_CARD_ROOTS)[]) {
    const result = buddyBrawlerCard(native, { ...base, kind });
    assert.equal(result.root, BUDDY_CARD_ROOTS[kind]);
    assert.ok(result.width > 0 && result.height > 0);
    assert.ok(result.svg.includes(`data-native-path="${result.root}"`));
    assert.ok(result.svg.includes('SHELLY'));
    assert.ok(result.svg.includes(base.portrait));
  }
  assert.equal(JSON.stringify(graph), before);
  const selected = buddyBrawlerCard(native, { ...base, selected: true });
  assert.ok(!selected.state.hidden?.has('brawler_list/selected_frame'));
  assert.ok(selected.svg.includes('data-native-path="brawler_list/selected_frame"'));
});

test('wrong source, absent roots and invalid local model values fail explicitly', () => {
  const wrong = new NativeUI({ ...graph, source: { ...graph.source, sourceSha256: 'other' } });
  assert.throws(() => buddyBrawlerCard(wrong, base), /invalid/);
  assert.throws(() => buddyBrawlerCard(native, { ...base, power: 12 }), /invalid/);
  assert.throws(() => buddyBrawlerCard(native, { ...base, trophies: -1 }), /invalid/);
  assert.throws(() => buddyBrawlerCard(native, { ...base, rarityFrame: 1000 }), /unavailable/);
  const missing = new NativeUI({ ...graph, exports: {} });
  assert.throws(() => buddyBrawlerCard(missing, base), /missing/);
});
