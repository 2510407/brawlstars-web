import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI, type NativeData, type NativeState } from '../../../src/ui/core/native';
import { configureShopPassTimeline, SHOP_PASS_TIMELINE } from '../../../src/ui/shop/shop-pass-animation';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/native/vault_pass_screen/ui.json', import.meta.url), 'utf8')) as NativeData;

test('shop pass timeline repeats the complete authored source interval at source timing', () => {
  const native = new NativeUI(data), state: NativeState = { frames: new Map<string, number | string>([[SHOP_PASS_TIMELINE.path, 400]]) };
  configureShopPassTimeline(native, state);
  assert.equal(state.frames?.has(SHOP_PASS_TIMELINE.path), false);
  assert.deepEqual(state.loops?.get(SHOP_PASS_TIMELINE.path), { first: 0, last: 1259, once: false, reconcileChildren: true });
  const clip = data.clips[native.findPath(SHOP_PASS_TIMELINE.path)!];
  assert.equal(clip.frames.length / clip.fps, 21);
  assert.equal(clip.labels.anim_start, SHOP_PASS_TIMELINE.sourceStart);
  assert.equal(clip.labels.out_animation, SHOP_PASS_TIMELINE.sourceEnd);
});

test('shop pass timeline rejects changed frame count, cadence, or source labels', () => {
  for (const edit of [
    (graph: NativeData) => { const id = new NativeUI(graph).findPath(SHOP_PASS_TIMELINE.path)!; graph.clips[id].frames.pop(); },
    (graph: NativeData) => { const id = new NativeUI(graph).findPath(SHOP_PASS_TIMELINE.path)!; graph.clips[id].fps = 30; },
    (graph: NativeData) => { const id = new NativeUI(graph).findPath(SHOP_PASS_TIMELINE.path)!; graph.clips[id].labels.out_animation = 1258; },
  ]) {
    const altered = structuredClone(data); edit(altered);
    assert.throws(() => configureShopPassTimeline(new NativeUI(altered), {}), /source identity/);
  }
});
