import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CURRENT_COLLECTION_BUILD } from '../../../src/ui/collection/current-collection-build';
import { COLLECTION_LAYOUT, currentCollectionRows, currentCollectionClassHudVisible } from '../../../src/ui/collection/current-collection-layout';

test('class HUD follows A784E8 visibility gate instead of always filtering the grid', () => {
  for (let sort = 0; sort <= 10; sort++) {
    assert.equal(currentCollectionClassHudVisible(sort, 0), sort === 9);
    assert.equal(currentCollectionClassHudVisible(sort, 1), false);
    assert.equal(currentCollectionClassHudVisible(sort, -1), false);
  }
});

test('current collection row count and centered origin match original ARM64 outputs', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/brawler-selector-audit/current-owner/native-layout-results.json', import.meta.url), 'utf8'));
  assert.equal(oracle.status, 'pass-bounded-window');
  assert.equal(oracle.vtableTypeGetter.type, 271);
  assert.equal(oracle.cases.length, 13);
  for (const fixture of oracle.cases) {
    const result = currentCollectionRows(fixture.height, fixture.scale, fixture.topInset, fixture.bottomInset);
    assert.equal(result.rows, fixture.ownedRows);
    assert.equal(result.top, fixture.rowOrigins[0]);
  }
});

test('current collection uses the APK tile configuration and source pair', () => {
  const inputs = JSON.parse(readFileSync(new URL('../../../../research/native/brawler-selector-audit/current-owner/ui-inputs.json', import.meta.url), 'utf8'));
  const tile = inputs.files.find((file: any) => file.parsed.id === 'hero_collection_popup_hero_tile').parsed;
  const popup = inputs.files.find((file: any) => file.parsed.id === 'hero_collection_popup').parsed;
  assert.equal(tile.sc_file, 'sc/brawler_collection.sc');
  assert.equal(tile.export_name, 'brawler_list');
  assert.equal(CURRENT_COLLECTION_BUILD.roots.brawler_list, 616);
  assert.deepEqual(COLLECTION_LAYOUT, popup.custom.float);
  assert.throws(() => currentCollectionRows(0));
});
