import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData } from '../../../src/game/core/types';
import { ProfileStore } from '../../../src/platform/profile/profile';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';
import { NativeAssets } from '../../../src/ui/shell/native-assets';
import { nativeBrawlerCard } from '../../../src/ui/core/native-screens';
import { NativeDefinitionPool, nativeDefinitionStore } from '../../../src/ui/core/native-definitions';

const read = (name: string) => JSON.parse(readFileSync(new URL('../public/assets/' + name, new URL("../../", import.meta.url)), 'utf8'));
const graph = read('native/current_collection/ui.json') as NativeData;
const game = read('game-data.json') as GameData;
const store = new ProfileStore();
const fixture = (native: NativeUI) => ({ brawlerSelector: native, state: NativeAssets.prototype.state, texts: {} }) as unknown as NativeAssets;
const card = (assets: NativeAssets, id: string, pool: NativeDefinitionPool, selected = 'shelly') => nativeBrawlerCard(assets, game.roster.find(b => b.id === id)!, store, `/assets/portraits/${id}.png`, selected, pool);

function resolved(svg: string) {
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]), set = new Set(ids);
  assert.equal(set.size, ids.length, 'Definition IDs remain unique');
  for (const match of svg.matchAll(/(?:href="#|url\(#)([^"\s)]+)/g)) assert.ok(set.has(match[1]), `Unresolved reference: ${match[1]}`);
}

test('real static cards share immutable leaves across initial and later hydration', () => {
  const native = new NativeUI(graph), assets = fixture(native), pool = new NativeDefinitionPool();
  const before = JSON.stringify(graph);
  const first = card(assets, 'nita', pool), count = pool.size;
  assert.ok(count > 0);
  const initialDefinitions = nativeDefinitionStore(pool);
  const second = card(assets, 'colt', pool), pending = pool.takePending();
  assert.ok(pool.size - count < count, 'Subsequent cards reuse most existing leaves');
  resolved(initialDefinitions.replace('</defs>', pending + '</defs>') + first + second);
  assert.equal(pool.takePending(), '', 'Flushing never emits duplicate IDs');
  const standalone = nativeBrawlerCard(assets, game.roster.find(b => b.id === 'nita')!, store, '/assets/portraits/nita.png');
  assert.ok(!standalone.includes(pool.prefix), 'A later independent render never inherits the pool');
  resolved(standalone);
  assert.equal(JSON.stringify(graph), before);
});

test('selected baked animation keeps render-local color IDs for NativeMotion', () => {
  const pool = new NativeDefinitionPool();
  const svg = card(fixture(new NativeUI(graph)), 'nita', pool, 'nita');
  assert.match(svg, /data-native-loop=/);
  assert.equal(pool.size, 0);
  assert.equal(pool.takePending(), '');
  assert.ok(!svg.includes(pool.prefix));
  resolved(svg);
});

test('different raster content with the same numeric source IDs is never aliased', () => {
  const changed = structuredClone(graph);
  for (const sprite of Object.values(changed.sprites!)) for (const tile of sprite.tiles ?? [sprite]) if (tile.path) tile.path = '/variant' + tile.path;
  const pool = new NativeDefinitionPool();
  const first = card(fixture(new NativeUI(graph)), 'nita', pool), oldCount = pool.size;
  const second = card(fixture(new NativeUI(changed)), 'nita', pool);
  assert.ok(pool.size > oldCount);
  resolved(nativeDefinitionStore(pool) + first + second);
});

test('local dependencies, actions and mutable motion definitions stay with their owner', () => {
  const pool = new NativeDefinitionPool();
  for (const body of ['<use href="#local"/>', '<path fill="url(#local)"/>', '<image id="local"/>', '<g><image/></g>', '<image data-action="open"/>', '<image data-native-motion="track"/>', '<animate attributeName="opacity"/>']) {
    assert.equal(pool.defineLeaf('g', '', body), null, body);
  }
  assert.equal(pool.size, 0);
  pool.dispose();
  assert.throws(() => pool.defineLeaf('g', '', '<image/>'), /disposed/);
});
