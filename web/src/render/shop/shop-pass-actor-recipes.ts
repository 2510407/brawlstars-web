import type { BRAWL_VICE_PASS_PORTRAITS } from './shop-pass-portraits';
import type { GameData, Row } from '../../game/core/types';
import { BUFFIES_ACTOR_BUILD } from '../actors/buffies-actors';
import { BUFFIES_DELIVERY_BUILD, validateBuffiesDeliveryCatalogue, type BuffiesDeliveryCatalogue } from '../../platform/progression/buffies-delivery';
import { hasPresentationCompanion } from '../actors/presentation';
import { validateSkinActorPackage, SKIN_ACTOR_PACKAGES, type SupportedSkinActor } from '../actors/skin-actors';
import { sourceAnimationAction, type NativeActorAnimations, type NativeAnimationManifest } from '../actors/native-animation';
import type { ShopPassRaster } from './shop-pass-raster-cache';

type ShopPassPortraitSlots = typeof BRAWL_VICE_PASS_PORTRAITS;
type SkinActorPackage = Parameters<typeof validateSkinActorPackage>[0];
type ActorManifestSource = SkinActorPackage['manifests'][keyof SkinActorPackage['manifests']];

export interface ShopPassActorPose {
  field: string;
  reference: string;
  action: string;
}

export interface ShopPassActorRecipe {
  id: string;
  brawlerId: string;
  characterName: string;
  skinName: string;
  skinConfName: string;
  pose: ShopPassActorPose;
}

interface Pin { path: string; sha256: string }
interface ShopPassStandalonePackage {
  build: { version: string; sha: string };
  apkSha256: string;
  id: string;
  brawlerId: string;
  sourceRows: { skin: Row; skinConf: Row; character: Row };
  manifests: Record<'standalone-manifest.json' | 'native-animation-manifest.json' | 'native-face-manifest.json' | 'native-material-manifest.json', ActorManifestSource>;
}
interface BuffiesActorSource {
  id: string;
  skinIndex: number;
  skin: Row;
  skinConf: Row;
  character: Row;
  animationAliases: Record<string, string>;
}
interface BuffiesActorManifest {
  build: { version: string; sha: string };
  actors: Record<string, BuffiesActorSource>;
  unresolved: { id: string; skin: string; error: string }[];
}
interface BuffiesBundle {
  build: { version: string; sha: string };
  manifests: Record<'actors' | 'animations' | 'materials' | 'faces', Pin>;
}

const hashPattern = /^[a-f0-9]{64}$/;

async function checkedPinnedJson<T>(pin: Pin): Promise<T> {
  if (!pin || typeof pin.path !== 'string' || !/^\/assets\/[a-zA-Z0-9_./-]+\.json$/.test(pin.path)
    || pin.path.includes('..') || !hashPattern.test(pin.sha256)) {
    throw new Error('Invalid Brawl Pass actor source pin');
  }
  const response = await fetch(pin.path);
  if (!response.ok) throw new Error(`Brawl Pass actor source returned HTTP ${response.status}: ${pin.path}`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== pin.sha256) throw new Error(`Brawl Pass actor source identity changed: ${pin.path}`);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

function assertBuild(game: GameData, slots: ShopPassPortraitSlots) {
  if (game.build.version !== slots.build.version || game.build.sha !== slots.build.fingerprint
    || game.build.version !== '70.647.1' || game.build.sha !== 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2') {
    throw new Error('Brawl Pass actor recipes belong to a different source build');
  }
}

function checkedAnimationActor(manifest: NativeAnimationManifest, game: GameData, id: string): NativeActorAnimations {
  if (manifest.build.version !== game.build.version || manifest.build.sha !== game.build.sha) {
    throw new Error(`Brawl Pass animation manifest belongs to a different build: ${id}`);
  }
  const actor = manifest.actors?.[id];
  if (!actor || !actor.bindings || !Object.keys(actor.bindings).length) {
    throw new Error(`Brawl Pass source animation actor is missing: ${id}`);
  }
  return actor;
}

export function resolveShopPassActorPose(actor: NativeActorAnimations | undefined, reference: string, field: string): ShopPassActorPose {
  const resolved = sourceAnimationAction(actor, reference, field);
  if (resolved.binding.field !== field || resolved.binding.reference !== reference) {
    throw new Error(`Brawl Pass animation source binding changed: ${field}/${reference}`);
  }
  return { field, reference, action: resolved.action };
}

function popupPose(skinConf: Row) {
  const dedicated = skinConf.BrawlPassPopupProfileAnim?.trim();
  const field = dedicated ? 'BrawlPassPopupProfileAnim' : 'ProfileAnim';
  const reference = dedicated || skinConf.ProfileAnim?.trim();
  if (!reference) throw new Error(`Brawl Pass source pose is missing: ${skinConf.Name ?? 'unknown skin'}`);
  return { field, reference };
}

function checkedManifestPin(value: ActorManifestSource | undefined, expectedName: string): Pin {
  if (!value || !value.path.endsWith(`/${expectedName}`) || !hashPattern.test(value.sha256)) {
    throw new Error(`Brawl Pass actor manifest pin is missing: ${expectedName}`);
  }
  return value;
}

async function skinRecipe(game: GameData, slot: ShopPassPortraitSlots['slots'][number]): Promise<ShopPassActorRecipe> {
  if (!Object.hasOwn(SKIN_ACTOR_PACKAGES, slot.skinId)) throw new Error(`Brawl Pass skin actor is not pinned: ${slot.skinId}`);
  const sourcePin = SKIN_ACTOR_PACKAGES[slot.skinId as SupportedSkinActor];
  const data = validateSkinActorPackage(await checkedPinnedJson<SkinActorPackage>(sourcePin), slot.skinId);
  const owner = game.roster.find(brawler => brawler.id === slot.id);
  if (!owner || owner.character.ItemName.toLowerCase() !== slot.id
    || data.brawlerId !== owner.id || data.sourceRows.character.ItemName.toLowerCase() !== owner.id) {
    throw new Error(`Brawl Pass skin owner is unresolved: ${slot.skinId}`);
  }
  const presentationSource = { id: data.id, character: data.sourceRows.character, skin: data.sourceRows.skin };
  if (hasPresentationCompanion(presentationSource, 'home')) {
    throw new Error(`Brawl Pass skin has a home presentation companion: ${slot.skinId}`);
  }
  const animationPin = checkedManifestPin(data.manifests['native-animation-manifest.json'], 'native-animation-manifest.json');
  const animations = await checkedPinnedJson<NativeAnimationManifest>(animationPin);
  const actor = checkedAnimationActor(animations, game, data.id);
  if (Object.keys(animations.actors).length !== 1) throw new Error(`Brawl Pass skin animation manifest is not single-actor: ${slot.skinId}`);
  const pose = popupPose(data.sourceRows.skinConf);
  return {
    id: data.id,
    brawlerId: owner.id,
    characterName: data.sourceRows.character.Name,
    skinName: data.sourceRows.skin.Name,
    skinConfName: data.sourceRows.skinConf.Name,
    pose: resolveShopPassActorPose(actor, pose.reference, pose.field),
  };
}

async function standaloneRecipe(game: GameData, slot: ShopPassPortraitSlots['brawlers'][number], slots: ShopPassPortraitSlots): Promise<ShopPassActorRecipe> {
  const source = game.roster.find(brawler => brawler.id === slot.id && brawler.character.Name === slot.character);
  if (!source?.skin || !source.skinConf) throw new Error(`Brawl Pass source brawler binding changed: ${slot.character}`);
  const actorPackage = await checkedPinnedJson<ShopPassStandalonePackage>({ path: slot.packagePath, sha256: slot.packageSha256 });
  if (actorPackage.build.version !== game.build.version || actorPackage.build.sha !== game.build.sha
    || actorPackage.apkSha256 !== slots.build.apkSha256 || actorPackage.id !== slot.actorPackageId
    || actorPackage.brawlerId !== slot.id
    || actorPackage.sourceRows.character.Name !== source.character.Name
    || actorPackage.sourceRows.skin.Name !== source.skin.Name
    || actorPackage.sourceRows.skinConf.Name !== source.skinConf.Name
    || actorPackage.sourceRows.skinConf.ProfileAnim !== slot.profileAnimation
    || source.skinConf.ProfileAnim !== slot.profileAnimation) {
    throw new Error(`Brawl Pass source portrait package changed: ${slot.actorPackageId}`);
  }
  const animationPin = checkedManifestPin(actorPackage.manifests['native-animation-manifest.json'], 'native-animation-manifest.json');
  const animations = await checkedPinnedJson<NativeAnimationManifest>(animationPin);
  const actor = checkedAnimationActor(animations, game, slot.actorPackageId);
  const profile = actor.bindings.profile;
  if (profile?.field !== 'ProfileAnim' || profile.reference !== slot.profileAnimation) {
    throw new Error(`Brawl Pass APK ProfileAnim binding is missing: ${slot.actorPackageId}/${slot.profileAnimation}`);
  }
  const pose = resolveShopPassActorPose(actor, slot.profileAnimation, 'ProfileAnim');
  if (pose.action !== 'profile') throw new Error(`Brawl Pass profile action key changed: ${slot.actorPackageId}`);
  return {
    id: slot.actorPackageId,
    brawlerId: source.id,
    characterName: source.character.Name,
    skinName: source.skin.Name,
    skinConfName: source.skinConf.Name,
    pose,
  };
}

async function buffieRecipes(game: GameData, slots: ShopPassPortraitSlots, catalogue: BuffiesDeliveryCatalogue): Promise<Map<string, ShopPassActorRecipe>> {
  validateBuffiesDeliveryCatalogue(catalogue);
  if (catalogue.build.version !== game.build.version || catalogue.build.sha !== game.build.sha
    || catalogue.apkSha256 !== slots.build.apkSha256 || BUFFIES_DELIVERY_BUILD.catalogue !== catalogue.catalogueSha256) {
    throw new Error('Brawl Pass Buffie catalogue belongs to a different source build');
  }
  const bundle = await checkedPinnedJson<BuffiesBundle>({ path: BUFFIES_ACTOR_BUILD.bundle, sha256: BUFFIES_ACTOR_BUILD.bundleSha256 });
  if (bundle.build.version !== game.build.version || bundle.build.sha !== game.build.sha) {
    throw new Error('Brawl Pass Buffie actor bundle belongs to a different source build');
  }
  const actorPin = bundle.manifests?.actors, animationPin = bundle.manifests?.animations;
  if (!actorPin || !animationPin) throw new Error('Brawl Pass Buffie actor/animation pins are missing');
  const [data, animations] = await Promise.all([
    checkedPinnedJson<BuffiesActorManifest>(actorPin),
    checkedPinnedJson<NativeAnimationManifest>(animationPin),
  ]);
  if (data.build.version !== game.build.version || data.build.sha !== game.build.sha
    || Object.keys(data.actors).length !== BUFFIES_ACTOR_BUILD.actors) {
    throw new Error('Brawl Pass Buffie actor catalogue is incomplete');
  }

  const recipes = new Map<string, ShopPassActorRecipe>();
  for (const slot of slots.buddies) {
    const id = `buffies_${slot.skinIndex}`;
    const source = data.actors[id];
    if (!source || source.id !== id || source.skinIndex !== slot.skinIndex
      || source.character.Name !== slot.character || source.skinConf.Character !== slot.character
      || source.skin.Conf !== source.skinConf.Name) {
      throw new Error(`Brawl Pass Buffie source binding changed: ${slot.skinIndex}`);
    }
    const owners = game.roster.filter(brawler => brawler.character.Name === slot.brawlerCharacter);
    if (owners.length !== 1) throw new Error(`Brawl Pass Buffie owner is unresolved: ${slot.brawlerCharacter}`);
    const owner = owners[0];
    const cards = catalogue.cards.filter(card => card.skinIndex === slot.skinIndex);
    const card = cards[0];
    if (cards.length !== 1 || card.character !== owner.character.Name || card.skin !== source.skin.Name) {
      throw new Error(`Brawl Pass Buffie card binding is unresolved: ${slot.skinIndex}`);
    }
    const animationActor = checkedAnimationActor(animations, game, id);
    const poseFields = popupPose(source.skinConf);
    recipes.set(slot.graphPath, {
      id,
      brawlerId: owner.id,
      characterName: source.character.Name,
      skinName: source.skin.Name,
      skinConfName: source.skinConf.Name,
      pose: resolveShopPassActorPose(animationActor, poseFields.reference, poseFields.field),
    });
  }
  return recipes;
}

export async function loadShopPassActorRecipes(game: GameData, slots: ShopPassPortraitSlots,
  catalogue: BuffiesDeliveryCatalogue): Promise<Map<string, ShopPassActorRecipe>> {
  assertBuild(game, slots);
  const [skins, standalone, buddies] = await Promise.all([
    Promise.all(slots.slots.map(slot => skinRecipe(game, slot))),
    Promise.all(slots.brawlers.map(slot => standaloneRecipe(game, slot, slots))),
    buffieRecipes(game, slots, catalogue),
  ]);
  const recipes = new Map<string, ShopPassActorRecipe>();
  for (const [index, slot] of slots.slots.entries()) {
    if (recipes.has(slot.graphPath)) throw new Error(`Duplicate Brawl Pass actor slot: ${slot.graphPath}`);
    recipes.set(slot.graphPath, skins[index]);
  }
  for (const [index, slot] of slots.brawlers.entries()) {
    if (recipes.has(slot.graphPath)) throw new Error(`Duplicate Brawl Pass actor slot: ${slot.graphPath}`);
    recipes.set(slot.graphPath, standalone[index]);
  }
  for (const [path, recipe] of buddies) {
    if (recipes.has(path)) throw new Error(`Duplicate Brawl Pass actor slot: ${path}`);
    recipes.set(path, recipe);
  }
  const expectedCount = slots.slots.length + slots.brawlers.length + slots.buddies.length;
  if (recipes.size !== expectedCount) throw new Error('Brawl Pass actor recipe set is incomplete');
  return recipes;
}

export function validateShopPassActorRecipes(rasters: readonly ShopPassRaster[], recipes: ReadonlyMap<string, ShopPassActorRecipe>) {
  if (!Array.isArray(rasters) || rasters.length !== recipes.size) throw new Error('Brawl Pass raster actor metadata is incomplete');
  const remaining = new Set(recipes.keys());
  for (const raster of rasters) {
    const recipe = recipes.get(raster.graphPath);
    const source = raster.actorSource;
    if (!recipe || !remaining.delete(raster.graphPath) || !source || typeof source !== 'object') {
      throw new Error(`Brawl Pass raster actor source is unresolved: ${raster.graphPath}`);
    }
    const pose = source.pose as Partial<ShopPassActorPose> | undefined;
    if (source.id !== recipe.id || source.brawlerId !== recipe.brawlerId
      || source.characterName !== recipe.characterName || source.skinName !== recipe.skinName
      || source.skinConfName !== recipe.skinConfName
      || !pose || pose.field !== recipe.pose.field || pose.reference !== recipe.pose.reference || pose.action !== recipe.pose.action) {
      throw new Error(`Brawl Pass raster actor source changed: ${raster.graphPath}`);
    }
  }
  if (remaining.size) throw new Error('Brawl Pass raster actor metadata is incomplete');
  return rasters;
}
