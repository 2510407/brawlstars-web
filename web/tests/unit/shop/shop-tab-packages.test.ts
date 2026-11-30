import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { SHOP_TAB_BUTTON_PACKAGES, loadShopTabButtonData } from '../../../src/ui/shop/shop-tab-button-packages';

test('all four pinned shop tab packages load their verified public graph and exact shape sprites', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async input => {
    assert.equal(typeof input, 'string', 'the loader fetches pinned path strings');
    const path = input as string;
    assert.ok(path.startsWith('/assets/native/shop_tab_button_sprites/'), `only pinned public graph is fetched: ${path}`);
    assert.ok(path.endsWith('/ui.json'), `only package graph is fetched: ${path}`);
    requested.push(path);
    const file = new URL(`../public${path}`, new URL("../../", import.meta.url));
    const bytes = await readFile(file);
    return new Response(bytes, { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    const configIds = Object.keys(SHOP_TAB_BUTTON_PACKAGES) as (keyof typeof SHOP_TAB_BUTTON_PACKAGES)[];
    assert.equal(configIds.length, 4);
    for (const configId of configIds) {
      const pin = SHOP_TAB_BUTTON_PACKAGES[configId];
      const data = await loadShopTabButtonData(configId);
      const rootId = data.exports[pin.root];
      assert.notEqual(rootId, undefined, `${configId} exports its pinned root`);
      assert.deepEqual(data.clips[rootId!].labels, { idle: 0, ready: 1 });
      assert.equal(data.source.sourceSha256, pin.sourceScSha256);
      assert.equal(Object.keys(data.sprites ?? {}).length, Object.keys(data.shapes).length);
      for (const [shapeId, sprite] of Object.entries(data.sprites ?? {})) {
        assert.equal(sprite.path, `/assets/native/${pin.runtimePackage}/shapes/${shapeId}.webp`);
        assert.equal('rasterScale' in sprite ? sprite.rasterScale : undefined, 2);
        assert.ok(Number.isInteger(sprite.width) && sprite.width > 0);
        assert.ok(Number.isInteger(sprite.height) && sprite.height > 0);
      }
    }
    assert.deepEqual(requested.sort(), configIds.map(id =>
      `/assets/native/${SHOP_TAB_BUTTON_PACKAGES[id].runtimePackage}/ui.json`).sort());
  } finally {
    globalThis.fetch = originalFetch;
  }
});
