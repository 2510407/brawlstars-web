import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { renderCurrentCollectionSortPopup } from '../../../src/ui/collection/current-collection-sort-popup';
import { CURRENT_COLLECTION_SORT_ORDER } from '../../../src/ui/collection/current-collection-sort';

const graph = JSON.parse(readFileSync(new URL('../../../public/assets/native/current_collection_sort/ui.json', import.meta.url), 'utf8')) as NativeData;
const texts = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;

test('renders source-rooted popup art and the ten localized menu values in source order', () => {
  const native = new NativeUI(graph);
  const result = renderCurrentCollectionSortPopup(native, texts, 10, 1280, 720, { left: 500, top: 100, right: 560, bottom: 140 });
  const values = [...result.html.matchAll(/data-value="(\d+)"/g)].map(match => Number(match[1]));
  assert.deepEqual(values, CURRENT_COLLECTION_SORT_ORDER);
  assert.equal((result.html.match(/role="menuitemradio"/g) ?? []).length, 10);
  assert.match(result.html, /role="menu"/);
  assert.match(result.html, /aria-checked="true" data-action="collection-sort-choice" data-value="10"/);
  assert.match(result.html, /current-sort-popup-bg-shape-30480/);
  assert.match(result.html, /current-sort-row-0-shape-6120/);
  assert.match(result.html, /Most Trophies/);
  assert.match(result.html, /id="current-sort-popup-bg-slice-/);
  assert.match(result.html, /class="current-collection-sort-rows"/);
  assert.equal(result.layout.placement, 'below');
});

test('keeps popup inside a short narrow viewport and enables popup scrolling', () => {
  const result = renderCurrentCollectionSortPopup(new NativeUI(graph), texts, 0, 180, 150,
    { left: 72, top: 120, right: 108, bottom: 144 });
  assert.ok(result.layout.left >= 0);
  assert.ok(result.layout.top >= 0);
  assert.ok(result.layout.left + result.layout.width <= 180);
  assert.ok(result.layout.top + result.layout.height <= 150);
  assert.equal(result.layout.placement, 'above');
  assert.match(result.html, /overflow:auto/);
  assert.ok(result.layout.height < CURRENT_COLLECTION_SORT_ORDER.length * result.layout.rowHeight + 24);
});

test('does not mutate the published source graph', () => {
  const before = JSON.stringify(graph);
  renderCurrentCollectionSortPopup(new NativeUI(graph), texts, 8, 390, 300,
    { left: 300, top: 80, right: 340, bottom: 110 });
  assert.equal(JSON.stringify(graph), before);
});

test('handles viewports smaller than the preferred popup edge padding', () => {
  const result = renderCurrentCollectionSortPopup(new NativeUI(graph), texts, 0, 1, 1,
    { left: 0, top: 0, right: 1, bottom: 1 });
  assert.ok(result.layout.left >= 0 && result.layout.top >= 0);
  assert.ok(result.layout.left + result.layout.width <= 1);
  assert.ok(result.layout.top + result.layout.height <= 1);
});

test('rejects graphs with mismatched native source roots', () => {
  const altered = { ...graph, exports: { ...graph.exports, button_chat_item: 12 } };
  assert.throws(() => renderCurrentCollectionSortPopup(new NativeUI(altered), texts, 0, 400, 300,
    { left: 10, top: 10, right: 50, bottom: 40 }), /source roots changed/);
});
