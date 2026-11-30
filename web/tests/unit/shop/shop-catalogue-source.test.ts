import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCataloguePortraitEntries, CATALOGUE_PORTRAIT_SOURCE, loadCataloguePortraitIndex } from '../../../src/platform/shop/shop-catalogue-data';

test('the shop catalogue and every portrait are included in the current published runtime inventory', async () => {
  const { files } = JSON.parse(await readFile(new URL('../../../assets/runtime.json', import.meta.url), 'utf8'));
  const indexName = CATALOGUE_PORTRAIT_SOURCE.indexPath.slice('/assets/'.length);
  assert.equal(files[indexName]?.sha256, CATALOGUE_PORTRAIT_SOURCE.indexSha256);
  const index = await loadCataloguePortraitIndex(async input => {
    assert.equal(input, CATALOGUE_PORTRAIT_SOURCE.indexPath);
    return new Response(await readFile(new URL('../../../public' + input, import.meta.url)));
  });
  const entries = buildCataloguePortraitEntries(index);
  assert.equal(entries.length, CATALOGUE_PORTRAIT_SOURCE.count);
  for (const { portrait } of entries) {
    const entry = files[portrait.path.slice('/assets/'.length)];
    assert.deepEqual(entry, { bytes: portrait.bytes, sha256: portrait.sha256 }, portrait.path);
  }
});
