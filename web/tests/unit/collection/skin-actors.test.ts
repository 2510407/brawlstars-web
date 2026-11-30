import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SKIN_ACTOR_PACKAGES, validateSkinActorPackage, SkinActorLibrary } from '../../../src/render/actors/skin-actors';
import { NativeFaceLibrary } from '../../../src/render/actors/native-faces';
import { ModelLibrary } from '../../../src/render/actors/models';
import { presentationTransform } from '../../../src/render/actors/presentation';
import { combatBodyScale } from '../../../src/render/combat/combat-body';

const pin = SKIN_ACTOR_PACKAGES.BullGuyFootbull;
const bytes = readFileSync(new URL('../public' + pin.path, new URL("../../", import.meta.url)));
const data = () => JSON.parse(bytes.toString());
const sha = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');

test('generic installed actors retain independent manifest pins and explicit source face states', () => {
  let withFace = 0, withoutFace = 0;
  for (const [id, source] of Object.entries(SKIN_ACTOR_PACKAGES)) {
    const raw = readFileSync(new URL('../public' + source.path, new URL("../../", import.meta.url)));
    assert.equal(sha(raw), source.sha256);
    const value = validateSkinActorPackage(JSON.parse(raw.toString()), id as keyof typeof SKIN_ACTOR_PACKAGES);
    const pet = value.sourceRows.skin.PetSkin, character = value.sourceRows.character;
    if (pet && (character.AlwaysShowWithPet === 'true' || character.ShowPetInHeroScreen === 'true'))
      assert.ok(Object.hasOwn(SKIN_ACTOR_PACKAGES, pet), `${id}: required companion ${pet} must be published`);
    if (source.faceStatus === 'source-bound') withFace++; else withoutFace++;
    for (const descriptor of Object.values(value.manifests))
      assert.equal(sha(readFileSync(new URL('../public' + descriptor.path, new URL("../../", import.meta.url)))), descriptor.sha256);
  }
  assert.ok(withFace >= 6 && withoutFace >= 10);
});

test('generic skins reject contradictory face states, missing provenance and wrong brawler identity', () => {
  const source = SKIN_ACTOR_PACKAGES.CactusPink;
  const raw = readFileSync(new URL('../public' + source.path, new URL("../../", import.meta.url)));
  for (const mutate of [
    (v: any) => { v.faces.status = 'source-bound'; },
    (v: any) => { v.sourceRows.skinConf.IdleFace = 'invented'; },
    (v: any) => { delete v.sourceInputHashes; },
    (v: any) => { v.sourceRows.character.ItemName = 'Colt'; },
  ]) { const value = JSON.parse(raw.toString()); mutate(value); assert.throws(() => validateSkinActorPackage(value, 'CactusPink')); }
});

test('published skin preserves the audited model, bindings and explicit source association', () => {
  assert.equal(sha(bytes), pin.sha256);
  const value = validateSkinActorPackage(data(), 'BullGuyFootbull');
  assert.equal(value.sourceRows.skinConf.Model, 'bull_footbull_redux_geo.glb');
  const original = JSON.parse(readFileSync(new URL('../../../../research/native/skin-actors-current/combat-extension/native-animation-manifest.json', import.meta.url), 'utf8'));
  for (const [name, descriptor] of Object.entries(value.manifests)) {
    const raw = readFileSync(new URL('../public' + descriptor.path, new URL("../../", import.meta.url)));
    assert.equal(sha(raw), descriptor.sha256);
    if (name === 'native-animation-manifest.json') {
      const actor = JSON.parse(raw.toString()).actors.BullGuyFootbull, current = actor.bindings;
      const model = readFileSync(new URL('../public' + actor.model, new URL("../../", import.meta.url)));
      const gltf = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12)).toString());
      const clipNames = new Set(gltf.animations.map((clip: { name: string }) => clip.name));
      for (const [action, prior] of Object.entries(original.actors.BullGuyFootbull.bindings))
        for (const [field, expected] of Object.entries(prior as Record<string, unknown>))
          if (field !== 'clip') assert.deepEqual(current[action]?.[field], expected, `${action}/${field}`);
      for (const [action, binding] of Object.entries(current) as [string, { field: string; reference: string }][]) {
        const references = value.sourceRows.skinConf[binding.field]?.split(';') ?? [];
        assert.ok(references.includes(binding.reference), `${action} has no matching source SkinConf field`);
        assert.ok(clipNames.has(current[action].clip), `${action} embedded clip is missing`);
      }
      assert.equal(current.profile.reference, value.sourceRows.skinConf.ProfileAnim);
    }
  }
  const source = { id: 'BullGuyFootbull', character: value.sourceRows.character, skin: value.sourceRows.skin };
  assert.ok(presentationTransform(source, 'home').scale > 0);
  assert.ok(presentationTransform(source, 'hero').scale > 0);
  assert.ok(combatBodyScale(source.character) > 0);
});

test('skin packages reject mismatched character, skin, build and manifest paths', () => {
  for (const mutate of [
    (v: any) => { v.sourceRows.skinConf.Character = 'ShotgunGirl'; },
    (v: any) => { v.sourceRows.skin.Name = 'BullDefault'; },
    (v: any) => { v.build.version = '16.1'; },
    (v: any) => { v.manifests['native-face-manifest.json'].path = '/other.json'; },
  ]) { const value = data(); mutate(value); assert.throws(() => validateSkinActorPackage(value, 'BullGuyFootbull')); }
});

test('standalone acquisition waits for its sibling before exposing failure for disposal', async () => {
  const lib = new ModelLibrary();
  let finish!: () => void, settled = false;
  lib.faces.load = async () => { throw new Error('injected face failure'); };
  lib.materials.load = async () => { await new Promise<void>(resolve => { finish = resolve; }); settled = true; };
  const standalone = { build: data().build, actors: { BullGuyFootbull: { id: 'BullGuyFootbull', model: '/actor.glb', animationAliases: {} } } };
  const animation: any = { build: standalone.build, actors: { BullGuyFootbull: { model: '/actor.glb', bindings: { idle: {} } } } };
  let returned = false;
  const loading = lib.loadStandalone(standalone, animation, { path: '', sha256: '' }, { path: '', sha256: '' }).finally(() => { returned = true; });
  const rejection = assert.rejects(loading, /injected face failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(returned, false);
  finish(); await rejection;
  assert.equal(settled, true); lib.dispose();
});

test('skin acquisition rejects a missing facial actor before loading its model', async () => {
  const originalFetch = globalThis.fetch, originalHas = NativeFaceLibrary.prototype.has;
  const requests: string[] = [];
  globalThis.fetch = async input => {
    const path = String(input); requests.push(path);
    return new Response(readFileSync(new URL('../public' + path, new URL("../../", import.meta.url))));
  };
  NativeFaceLibrary.prototype.has = () => false;
  try {
    await assert.rejects(SkinActorLibrary.load('BullGuyFootbull'), /facial actor is missing/);
    assert.ok(requests.every(path => !path.endsWith('.glb')));
  } finally { globalThis.fetch = originalFetch; NativeFaceLibrary.prototype.has = originalHas; }
});
