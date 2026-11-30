import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { prepareRecruitRoadArtwork } from '../../../src/ui/progression/recruit-road-data';
import { MAPMAKER_MODIFIER_ROWS } from '../../../src/platform/mapmaker/mapmaker-modifier-catalogue';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker_modifiers/ui.json', import.meta.url), 'utf8')) as NativeData;

async function imageRequests(run: (requested: string[]) => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  const requested: string[] = [];
  class FakeImage {
    onload: (() => void) | null = null;
    set src(value: string) { requested.push(value); queueMicrotask(() => this.onload?.()); }
  }
  Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
  try { await run(requested); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, 'Image', descriptor);
    else Reflect.deleteProperty(globalThis, 'Image');
  }
}

test('root-scoped preparation covers real rendered modifier poses without loading every unused icon', async () => imageRequests(async requested => {
  const native = new NativeUI(graph);
  const icons = MAPMAKER_MODIFIER_ROWS.flatMap(row => row.iconExport === null ? [] : [row.iconExport]);
  const roots = ['popup_editor_modifier', 'modifier_item', ...icons];
  const renderings = roots.map(name => native.render(1024, 576, [{ name, x: 0, y: 0 }]));
  for (const frame of ['active', 'inactive']) renderings.push(native.render(640, 100, [{ name: 'modifier_item', x: 0, y: 0 }],
    { frames: new Map([['modifier_item/mod_toggle', frame]]) }));
  const usedByRenderedArt = new Set(renderings.flatMap(html => [...html.matchAll(/<image\b[^>]*\bhref="([^"]+)"/g)].map(match => match[1])));
  assert.ok(usedByRenderedArt.size > 10);
  await prepareRecruitRoadArtwork(native, roots);
  const loaded = new Set(requested);
  assert.equal(loaded.size, requested.length, 'preparation must deduplicate repeated art paths');
  for (const path of usedByRenderedArt) assert.ok(loaded.has(path), `rendered source art was not prepared: ${path}`);
  const chosenCount = loaded.size;
  requested.length = 0;
  await prepareRecruitRoadArtwork(native);
  assert.ok(new Set(requested).size > chosenCount, 'scoped preparation should omit art used only by unrelated icons');
}));

test('an unknown source root fails before issuing image requests', async () => imageRequests(async requested => {
  await assert.rejects(prepareRecruitRoadArtwork(new NativeUI(graph), ['missing_modifier_export']), /root is missing/);
  assert.deepEqual(requested, []);
}));
