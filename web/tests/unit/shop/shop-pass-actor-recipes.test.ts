import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { GameData } from '../../../src/game/core/types';
import { BUFFIES_ACTOR_BUILD } from '../../../src/render/actors/buffies-actors';
import { BRAWL_VICE_PASS_PORTRAITS } from '../../../src/render/shop/shop-pass-portraits';
import {
  loadShopPassActorRecipes,
  resolveShopPassActorPose,
  validateShopPassActorRecipes,
} from '../../../src/render/shop/shop-pass-actor-recipes';
import type { ShopPassRasterManifest } from '../../../src/render/shop/shop-pass-raster-cache';
import type { BuffiesDeliveryCatalogue } from '../../../src/platform/progression/buffies-delivery';
import type { NativeActorAnimations } from '../../../src/render/actors/native-animation';

const game = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const catalogue = JSON.parse(readFileSync(new URL('../../../public/assets/native/buffies/delivery.json', import.meta.url), 'utf8')) as BuffiesDeliveryCatalogue;
const stagedManifestPath = new URL('../../../../research/performance/current/shop-pass-portrait-cache-80aae55be800/staged-package/manifest.json', import.meta.url);
const stagedBytes = readFileSync(stagedManifestPath);
assert.equal(createHash('sha256').update(stagedBytes).digest('hex'), '971320df78fb02267a4fc73fb69e09b3e9ba91082f322c16772cb6d91fb946b1');
const stagedManifest = JSON.parse(stagedBytes.toString('utf8')) as ShopPassRasterManifest;

async function withLocalAssetFetch<T>(run: (requests: string[]) => Promise<T>) {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://local.test').pathname;
    requests.push(path);
    try {
      const bytes = readFileSync(new URL('../public' + path, new URL("../../", import.meta.url)));
      return new Response(bytes, { status: 200 });
    } catch {
      return new Response('not found', { status: 404 });
    }
  }) as typeof fetch;
  try { return await run(requests); }
  finally { globalThis.fetch = originalFetch; }
}

test('current pinned actor recipes match all six staged raster source bindings', async () => {
  await withLocalAssetFetch(async requests => {
    const recipes = await loadShopPassActorRecipes(game, BRAWL_VICE_PASS_PORTRAITS, catalogue);
    assert.equal(recipes.size, 6);
    validateShopPassActorRecipes(stagedManifest.portraits, recipes);
    assert.deepEqual(recipes.get('panel_vault_pass/bp_vault_anim/buddy_1/hero_area_1/hero_ph'), {
      id: 'buffies_1436', brawlerId: 'shelly', characterName: 'ShotgunGirlBuddy',
      skinName: 'ShotgunGirlBuddyHC', skinConfName: 'ShotgunGirlBuddyHC',
      pose: { field: 'ProfileAnim', reference: 'ShellyKeychainDefaultIdle', action: 'profile' },
    });
    assert.ok(requests.includes(BUFFIES_ACTOR_BUILD.bundle));
    assert.ok(requests.includes('/assets/buffies/actors.json'));
    assert.ok(requests.includes('/assets/buffies/animations.json'));
    assert.ok(requests.every(path => !/\.(?:glb|gltf|mtx|sctx|png|webp)$/i.test(path)
      && !/standalone-manifest|native-(?:face|material)-manifest/i.test(path)));
  });
});

test('game owner and source profile drift reject the current actor packages', async () => {
  const changedProfile = structuredClone(game);
  changedProfile.roster.find(row => row.id === 'kaze')!.skinConf!.ProfileAnim = 'UnknownProfile';
  await withLocalAssetFetch(async () => {
    await assert.rejects(loadShopPassActorRecipes(changedProfile, BRAWL_VICE_PASS_PORTRAITS, catalogue), /package changed/);
  });

  const changedOwner = structuredClone(game);
  changedOwner.roster.find(row => row.id === 'shelly')!.character.Name = 'OtherCharacter';
  await withLocalAssetFetch(async () => {
    await assert.rejects(loadShopPassActorRecipes(changedOwner, BRAWL_VICE_PASS_PORTRAITS, catalogue), /owner is unresolved/);
  });
});

test('source animation resolver rejects a different row field or reference', () => {
  const actor: NativeActorAnimations = {
    model: '/actor', modelSha256: 'a'.repeat(64),
    bindings: { profile: {
      reference: 'GeishaProfile', field: 'ProfileAnim', clip: 'profile', file: 'profile.glb',
      frameRate: 0, frameCount: 1, poseOnly: true, sourceStart: 0, sourceEnd: 0,
      start: 0, end: 0, speed: 1, looping: false, fadeSeconds: 0,
    } },
  };
  assert.deepEqual(resolveShopPassActorPose(actor, 'GeishaProfile', 'ProfileAnim'), {
    field: 'ProfileAnim', reference: 'GeishaProfile', action: 'profile',
  });
  assert.throws(() => resolveShopPassActorPose(actor, 'OtherProfile', 'ProfileAnim'));
  assert.throws(() => resolveShopPassActorPose(actor, 'GeishaProfile', 'IntroAnim'));
});

test('raster actor metadata must exactly match its pinned source recipe', async () => {
  await withLocalAssetFetch(async () => {
    const recipes = await loadShopPassActorRecipes(game, BRAWL_VICE_PASS_PORTRAITS, catalogue);
    for (const change of [
      (manifest: ShopPassRasterManifest) => { manifest.portraits[0].actorSource.characterName = 'WrongCharacter'; },
      (manifest: ShopPassRasterManifest) => { manifest.portraits[0].actorSource.skinName = 'WrongSkin'; },
      (manifest: ShopPassRasterManifest) => { manifest.portraits[0].actorSource.skinConfName = 'WrongSkinConf'; },
      (manifest: ShopPassRasterManifest) => { manifest.portraits[0].actorSource.brawlerId = 'wrong-owner'; },
      (manifest: ShopPassRasterManifest) => { (manifest.portraits[0].actorSource.pose as { field: string }).field = 'BrawlPassPopupProfileAnim'; },
      (manifest: ShopPassRasterManifest) => { (manifest.portraits[0].actorSource.pose as { reference: string }).reference = 'WrongProfile'; },
      (manifest: ShopPassRasterManifest) => { (manifest.portraits[0].actorSource.pose as { action: string }).action = 'wrong-action'; },
      (manifest: ShopPassRasterManifest) => { manifest.portraits[0].actorSource.id = 'wrong-actor'; },
    ]) {
      const modified = structuredClone(stagedManifest);
      change(modified);
      assert.throws(() => validateShopPassActorRecipes(modified.portraits, recipes));
    }
    assert.throws(() => validateShopPassActorRecipes(stagedManifest.portraits.slice(1), recipes), /incomplete/);
  });
});
