import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Texture, TextureLoader } from 'three';
import { PennyCombatSources } from '../../../src/render/combat/penny-combat-sources';
import { PENNY_COMBAT_BUILD } from '../../../src/render/combat/penny-combat-build';
import { PENNY_ATLAS_WINDOWS } from '../../../src/render/combat/penny-atlas-window-build';

const read = (path: string) => readFileSync(new URL(`../public${path}`, new URL("../../", import.meta.url)));
const data = JSON.parse(read(PENNY_COMBAT_BUILD.path).toString('utf8'));
const fetchBlob = globalThis.fetch.bind(globalThis);
async function decodedTexture(url: string) {
  assert.ok(url.startsWith('blob:'));
  const bytes = await (await fetchBlob(url)).arrayBuffer(), view = new DataView(bytes);
  assert.equal(view.getUint32(0), 0x89504e47);
  return new Texture({ width: view.getUint32(16), height: view.getUint32(20) });
}

test('the published supplemental graphs resolve by source/export and allocate their distinct atlas identities', async t => {
  const textures: Texture[] = [], disposed = new Set<Texture>();
  const requests = new Set<string>();
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => { requests.add(String(input)); return new Response(read(String(input))); });
  t.mock.method(TextureLoader.prototype, 'loadAsync', async (url: string) => {
    const texture = await decodedTexture(url); textures.push(texture);
    texture.addEventListener('dispose', () => disposed.add(texture));
    return texture;
  });
  const owner = await PennyCombatSources.load();
  try {
    assert.equal(owner.data.kind, 'cannon');
    assert.equal(owner.data.character.Name, 'ArtilleryDudeTurret');
    assert.ok(owner.graph('sc/effects.sc', 'cannon_projectile_blue'));
    assert.ok(owner.graph('sc/effects.sc', 'cannon_projectile_red'));
    assert.ok(owner.graph('sc/effects_brawler.sc', 'gadget_primo_meteor_target'));
    assert.ok(owner.graph('sc/effects_brawler.sc', 'fireball_explosion_ulti_blue'));
    assert.equal(owner.graph('sc/effects.sc', 'gadget_primo_meteor_target'), undefined);
    const identities = new Set(data.graphs.flatMap((entry: { path: string }) => JSON.parse(read(entry.path).toString('utf8')).textures.map((texture: { sha256: string; width: number; height: number }) => `${texture.sha256}:${texture.width}:${texture.height}`)));
    assert.equal(textures.length, identities.size);
    assert.equal(textures.reduce((sum, texture) => { const image = texture.image as { width: number; height: number }; return sum + image.width * image.height * 4; }, 0), PENNY_ATLAS_WINDOWS.rgba8Bytes.windowed);
    for (const [original, transport] of Object.entries(PENNY_ATLAS_WINDOWS.graphs)) {
      assert.equal(requests.has(original), false, 'full original graph is not acquired');
      assert.equal(requests.has(transport.path), true);
    }
  } finally { owner.dispose(); }
  await Promise.resolve();
  assert.equal(disposed.size, textures.length);
  owner.dispose();
  assert.throws(() => owner.graph('sc/effects.sc', 'cannon_projectile_blue'), /disposed/);
});

test('corrupt graph bytes reject preparation and release all successful sibling resources before retry', async t => {
  let corrupt = true;
  const allocated: Texture[] = [], disposed = new Set<Texture>();
  const target = PENNY_ATLAS_WINDOWS.graphs[data.graphs[0].path as keyof typeof PENNY_ATLAS_WINDOWS.graphs].path;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const path = String(input);
    return new Response(corrupt && path === target ? '{}' : read(path));
  });
  t.mock.method(TextureLoader.prototype, 'loadAsync', async (url: string) => {
    await new Promise<void>(resolve => setImmediate(resolve));
    const texture = await decodedTexture(url); allocated.push(texture);
    texture.addEventListener('dispose', () => disposed.add(texture));
    return texture;
  });
  await assert.rejects(PennyCombatSources.load(), /identity changed/);
  await Promise.resolve();
  assert.ok(allocated.length > 0);
  assert.equal(disposed.size, allocated.length, 'successful siblings cannot create leaked resources after rejection');
  corrupt = false;
  const owner = await PennyCombatSources.load();
  assert.ok(owner.graph('sc/effects.sc', 'cannon_projectile_blue'));
  owner.dispose(); await Promise.resolve();
  assert.equal(disposed.size, allocated.length);
});

test('a failed package response leaves no singleton state and can be retried', async t => {
  let fail = true;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => fail
    ? new Response('unavailable', { status: 503 }) : new Response(read(String(input))));
  t.mock.method(TextureLoader.prototype, 'loadAsync', decodedTexture);
  await assert.rejects(PennyCombatSources.load(), /HTTP 503/);
  fail = false;
  const owner = await PennyCombatSources.load();
  assert.ok(owner.graph('sc/effects_brawler.sc', 'penny_wood_frag_1'));
  owner.dispose();
});
