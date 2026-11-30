import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { SHOP_TAB_BUTTON_PACKAGES } from '../../../src/ui/shop/shop-tab-button-packages';

test('atlas-backed scenes keep pattern references local across successive render identities', () => {
  const source = SHOP_TAB_BUTTON_PACKAGES.bazaar_tab_button_season;
  const native = new NativeUI(JSON.parse(readFileSync(new URL(`../public/assets/native/${source.package}/ui.json`, new URL("../../", import.meta.url)), 'utf8')));
  let previousIds = new Set<string>();
  for (const [prefix, frame] of [['first-', 'idle'], ['second-', 'ready'], ['second-', 'idle'], ['third-', 'ready']] as const) {
    const svg = native.render(1024, 576, [{ name: 'button_navi_shop', x: 120, y: 180 }],
      { frames: new Map([['button_navi_shop', frame]]) }, prefix);
    const patterns = new Set([...svg.matchAll(/<pattern id="([^"]+)"/g)].map(match => match[1]));
    const references = [...svg.matchAll(/fill="url\(#([^)]*atlas-[^)]*)\)"/g)].map(match => match[1]);
    assert.ok(references.length > 0, 'real source polygons must use the atlas');
    for (const ref of references) {
      assert.ok(patterns.has(ref), `missing local atlas ${ref}`);
      assert.ok(ref.startsWith(prefix), `stale render identity ${ref}`);
    }
    if (prefix !== 'second-') for (const ref of references) assert.ok(!previousIds.has(ref));
    previousIds = patterns;
  }
});
