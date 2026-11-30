import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { NativeMaterialLibrary, NATIVE_MATERIAL_BUILD } from '../../../src/render/materials/native-materials';

const adapter = new URL('../../../../research/native/combat-summons/penny-runtime-adapter/native-material-manifest.json', import.meta.url);
const source = JSON.parse(readFileSync(adapter, 'utf8'));
const actorId = 'ArtilleryDudeTurret';
const build = { version: NATIVE_MATERIAL_BUILD.version, sha: NATIVE_MATERIAL_BUILD.fingerprint };
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const reorder = (value: unknown): unknown => Array.isArray(value) ? value.map(reorder)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reorder(child)])) : value;

test('the actual Penny manifest loads its original MTX packages regardless of JSON member order', async t => {
  const manifestBytes = new TextEncoder().encode(JSON.stringify(source));
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const path = String(input);
    return path === '/fixture/materials.json' ? new Response(manifestBytes)
      : new Response(readFileSync(new URL(`../public${path}`, new URL("../../", import.meta.url))));
  });
  const library = new NativeMaterialLibrary();
  try {
    await library.load(build, '/fixture/materials.json', sha(manifestBytes));
    await library.ensure(actorId);
    assert.deepEqual(library.diagnostics, { actors: 1, textures: Object.keys(source.textures).length });
  } finally { library.dispose(); }
});

test('mip schema comparison still rejects changed values, missing/extra members and reordered levels', async t => {
  const textureId = Object.keys(source.textures).find(id => source.textures[id].levels.length > 1)!;
  assert.ok(textureId);
  let candidate = structuredClone(source);
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => String(input) === '/fixture/materials.json'
    ? new Response(JSON.stringify(candidate)) : new Response(readFileSync(new URL(`../public${String(input)}`, new URL("../../", import.meta.url)))));
  const mutations = [
    (levels: Record<string, unknown>[]) => { levels[0].width = Number(levels[0].width) + 1; },
    (levels: Record<string, unknown>[]) => { delete levels[0].offset; },
    (levels: Record<string, unknown>[]) => { levels[0].extra = 0; },
    (levels: Record<string, unknown>[]) => { levels.reverse(); },
  ];
  for (const mutate of mutations) {
    candidate = structuredClone(source);
    candidate.actors[actorId].materials = [{ ...candidate.actors[actorId].materials[0], textures: { diffuseTex: textureId }, menuTextures: {} }];
    mutate(candidate.textures[textureId].levels);
    const library = new NativeMaterialLibrary();
    try {
      await library.load(build, '/fixture/materials.json');
      await assert.rejects(library.ensure(actorId), /Native texture schema changed/);
      assert.equal(library.diagnostics.actors, 0);
    } finally { library.dispose(); }
  }
});

test('extensions accept reordered objects while preserving recipe identity and rejecting semantic changes', async t => {
  let candidate = structuredClone(source);
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(candidate)));
  const library = new NativeMaterialLibrary();
  try {
    await library.load(build, '/fixture/materials.json');
    const original = library.modelIdentity(actorId);
    candidate = reorder(source);
    await library.load(build, '/fixture/materials.json', undefined, true);
    assert.equal(library.modelIdentity(actorId), original);
    for (const mutate of [
      (actor: typeof candidate.actors[string]) => { actor.materials[0].source.constants.reverse(); },
      (actor: typeof candidate.actors[string]) => { actor.modelSha256 = 'changed'; },
      (actor: typeof candidate.actors[string]) => { delete actor.materials[0].source.blendMode; },
      (actor: typeof candidate.actors[string]) => { actor.materials[0].extra = true; },
    ]) {
      candidate = structuredClone(source);
      mutate(candidate.actors[actorId]);
      await assert.rejects(library.load(build, '/fixture/materials.json', undefined, true), /extension changed existing actors/);
      assert.equal(library.modelIdentity(actorId), original);
    }
  } finally { library.dispose(); }
});
