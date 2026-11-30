import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { heroPanelGraph, loadHeroPanel, validateHeroPanelCrop } from '../../../src/ui/collection/hero-panel';
import { HERO_RIGHT_HUD_BUILD } from '../../../src/ui/collection/hero-right-hud-build';
import { HERO_PANEL_CROP_BUILD } from '../../../src/ui/collection/hero-panel-crop-build';
import type { NativeData } from '../../../src/ui/core/native';

test('hero multiply extraction retains the two source draws and freezes the selected HUD state', async () => {
  const original = JSON.parse(readFileSync(new URL('../public' + HERO_RIGHT_HUD_BUILD.graph.path, new URL("../../", import.meta.url)), 'utf8')) as NativeData;
  const before = JSON.stringify(original), graph = heroPanelGraph(original);
  const root = graph.clips[2333];
  assert.deepEqual(root.frames, [original.clips[2333].frames[0].slice(0, 2)]);
  assert.equal(root.frames.length, 1, 'GPU playback must not alternate no_buddy/buddy_visible');
  assert.deepEqual(root.blending, [3, 3]);
  assert.equal(graph.clips[873], original.clips[873]);
  assert.equal(graph.shapes[580], original.shapes[580]);
  assert.equal(graph.matrices, original.matrices);
  assert.equal(graph.colors, original.colors);
  assert.deepEqual(Object.keys(graph.textures), ['0']);
  assert.equal(JSON.stringify(original), before);
  const altered = structuredClone(original); altered.clips[2333].blending[1] = 0;
  assert.throws(() => heroPanelGraph(altered), /source changed/);
  const crop = JSON.parse(readFileSync(new URL('../public' + HERO_PANEL_CROP_BUILD.graph.path, new URL("../../", import.meta.url)), 'utf8'));
  assert.equal(await validateHeroPanelCrop(crop, original), crop);
  const shifted = structuredClone(crop); shifted.shapes[580][0].vertices[0][2]++;
  await assert.rejects(validateHeroPanelCrop(shifted, original), /geometry changed/);
  const savedFetch = globalThis.fetch, savedWarn = console.warn;
  let requests = 0;
  try {
    const bytes = readFileSync(new URL('../public' + HERO_PANEL_CROP_BUILD.graph.path, new URL("../../", import.meta.url)));
    globalThis.fetch = async path => { assert.equal(String(path), HERO_PANEL_CROP_BUILD.graph.path); requests++; return new Response(bytes); };
    const [first, second] = await Promise.all([loadHeroPanel(original), loadHeroPanel(original)]);
    assert.equal(first, second); assert.equal(requests, 1);
    const retrySource = structuredClone(original);
    globalThis.fetch = async () => { requests++; return requests === 2 ? new Response('unavailable', { status: 503 }) : new Response(bytes); };
    console.warn = () => {};
    assert.equal((await loadHeroPanel(retrySource)).textures[0].width, 4096);
    assert.equal((await loadHeroPanel(retrySource)).textures[0].width, 64);
    assert.equal(requests, 3);
  } finally { globalThis.fetch = savedFetch; console.warn = savedWarn; }
});
