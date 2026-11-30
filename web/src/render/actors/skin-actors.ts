import { Group, Mesh, type WebGLRenderer } from 'three';
import type { Row } from '../../game/core/types';
import { loadVerifiedJson } from '../../platform/data/verified-json';
import { ModelLibrary, type ActorManifestSource, type StandaloneActorManifest } from './models';
import type { NativeAnimationManifest } from './native-animation';
import { COMBAT_BODY_BUILD, combatBodyScale } from '../combat/combat-body';
import { PRESENTATION_BUILD, hasPresentationCompanion, presentationTransform, type PresentationContext } from './presentation';
import { NativeActorMaterial } from '../materials/native-materials';
import { SKIN_ACTOR_PACKAGES, type SupportedSkinActor } from './skin-actor-packages';
import { heroSkinTitleTid } from '../../ui/collection/hero-skin-title';
export { SKIN_ACTOR_PACKAGES, type SupportedSkinActor } from './skin-actor-packages';

interface SkinActorPackage {
  build: { version: string; sha: string }; apkSha256: string; id: string; brawlerId: string;
  sourceRows: { skin: Row; skinConf: Row; character: Row };
  sourceInputHashes?: Record<string, { sha256: string; bytes: number }>;
  faces?: { status: 'source-bound' | 'no-source-binding' };
  manifests: Record<'standalone-manifest.json' | 'native-animation-manifest.json' | 'native-face-manifest.json' | 'native-material-manifest.json', ActorManifestSource>;
}

export function validateSkinActorPackage(value: SkinActorPackage, id: SupportedSkinActor) {
  const source: { path: string; brawlerId: string; character: string; faceStatus: 'source-bound' | 'no-source-binding'; manifestPrefix?: string } = SKIN_ACTOR_PACKAGES[id];
  if (!source || value.build.version !== PRESENTATION_BUILD.version || value.build.sha !== PRESENTATION_BUILD.fingerprint
    || value.apkSha256 !== '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88'
    || value.id !== id || value.brawlerId !== source.brawlerId
    || value.sourceRows.skin.Name !== id || value.sourceRows.skin.Conf !== value.sourceRows.skinConf.Name
    || value.sourceRows.skinConf.Character.split(';')[0] !== source.character || value.sourceRows.character.Name !== source.character
    || value.sourceRows.character.ItemName.toLowerCase() !== value.brawlerId)
    throw new Error('Skin actor source association changed');
  const prefix = source.manifestPrefix ?? source.path.slice(0, source.path.lastIndexOf('/') + 1);
  const hasSourceFace = Object.entries(value.sourceRows.skinConf).some(([name, content]) => name.endsWith('Face') && content.trim());
  if (hasSourceFace !== (source.faceStatus === 'source-bound')
    || (value.faces?.status ?? ('manifestPrefix' in source ? undefined : 'source-bound')) !== source.faceStatus)
    throw new Error('Skin source face availability changed');
  if ('manifestPrefix' in source && !value.sourceInputHashes) throw new Error('Skin source input identities are missing');
  for (const name of ['standalone-manifest.json', 'native-animation-manifest.json', 'native-face-manifest.json', 'native-material-manifest.json'] as const) {
    const manifest = value.manifests[name];
    if (!manifest || manifest.path !== prefix + name || !/^[a-f0-9]{64}$/.test(manifest.sha256)) throw new Error('Skin actor manifest identity is missing');
  }
  return value;
}

export class SkinActorLibrary {
  private disposed = false;
  private constructor(readonly id: SupportedSkinActor, readonly models: ModelLibrary, private readonly data: SkinActorPackage,
    private readonly companion: SkinActorLibrary | null = null) {}
  get brawlerId() { return this.data.brawlerId; }
  get heroTitleTid() { return heroSkinTitleTid(this.data.sourceRows.skin); }

  static async load(id: SupportedSkinActor) {
    return this.loadWithDependencies(id, new Set());
  }

  static async loadPortrait(id: SupportedSkinActor) {
    return this.loadWithDependencies(id, new Set(), false);
  }

  private static async loadWithDependencies(id: SupportedSkinActor, ancestors: ReadonlySet<string>, withCompanions = true): Promise<SkinActorLibrary> {
    if (ancestors.has(id)) throw new Error('Cyclic skin presentation companion');
    if (!Object.hasOwn(SKIN_ACTOR_PACKAGES, id)) throw new Error('Unsupported skin actor');
    const data = validateSkinActorPackage(await loadVerifiedJson<SkinActorPackage>(SKIN_ACTOR_PACKAGES[id]), id);
    const [standalone, animation] = await Promise.all([
      loadVerifiedJson<StandaloneActorManifest>(data.manifests['standalone-manifest.json']),
      loadVerifiedJson<NativeAnimationManifest>(data.manifests['native-animation-manifest.json']),
    ]);
    if (Object.keys(standalone.actors).length !== 1 || !standalone.actors[id] || Object.keys(animation.actors).length !== 1 || !animation.actors[id])
      throw new Error('Skin actor manifest contains a different actor');
    const models = new ModelLibrary();
    try {
      await models.loadStandalone(standalone, animation, data.manifests['native-face-manifest.json'], data.manifests['native-material-manifest.json']);
      const expectedFace = SKIN_ACTOR_PACKAGES[id].faceStatus === 'source-bound';
      if (models.faces.has(id) !== expectedFace)
        throw new Error(expectedFace ? 'Skin facial actor is missing from its manifest' : 'Skin has an unexpected facial actor');
      await models.ensure([id]);
      const material = models.materials.modelIdentity(id);
      if (!material || material.modelSha256 !== animation.actors[id].modelSha256)
        throw new Error('Skin native material model identity changed');
      if (data.sourceInputHashes) for (const [field, slot] of [['DiffuseTexture', 'diffuseTex'], ['SpecularTexture', 'specularTex']] as const) {
        const file = data.sourceRows.skin[field]?.replace(/^sc3d\//, '').split('#')[0];
        if (!file) continue;
        const identity = data.sourceInputHashes['sc3d/' + file];
        const recipes = material.materials.filter(recipe => recipe.textures[slot]);
        if (!identity || !recipes.length || recipes.some(recipe => models.materials.sourceTexture(recipe.textures[slot])?.sourceSha256 !== identity.sha256))
          throw new Error(`Skin source texture override is unresolved: ${id}/${field}`);
      }
      let meshes = 0;
      models.models.get(id)!.scene.traverse(node => {
        if (!(node instanceof Mesh)) return;
        meshes++;
        for (const actual of Array.isArray(node.material) ? node.material : [node.material])
          if (!(actual instanceof NativeActorMaterial) || !material.materials.some(recipe => recipe.name === actual.name))
            throw new Error(`Skin mesh has no source material: ${id}/${node.name}`);
      });
      if (!meshes) throw new Error('Skin actor has no source meshes');
      const source = { id, character: data.sourceRows.character, skin: data.sourceRows.skin };
      const needsCompanion = (Object.keys(PRESENTATION_BUILD.contexts) as PresentationContext[])
        .some(context => hasPresentationCompanion(source, context));
      let companion: SkinActorLibrary | null = null;
      if (needsCompanion && withCompanions) {
        const pet = data.sourceRows.skin.PetSkin;
        if (!Object.hasOwn(SKIN_ACTOR_PACKAGES, pet)) throw new Error('Skin presentation companion is not published');
        companion = await this.loadWithDependencies(pet as SupportedSkinActor, new Set([...ancestors, id]));
      }
      return new SkinActorLibrary(id, models, data, companion);
    } catch (error) { models.dispose(); throw error; }
  }

  presentation(context: PresentationContext) {
    this.requireLive();
    const source = { id: this.id, character: this.data.sourceRows.character, skin: this.data.sourceRows.skin };
    const libraries: SkinActorLibrary[] = [this];
    if (hasPresentationCompanion(source, context)) {
      if (!this.companion) throw new Error('Skin presentation companion is not published');
      libraries.push(this.companion);
    }
    const members = libraries.map(library => {
      const member = { id: library.id, character: library.data.sourceRows.character, skin: library.data.sourceRows.skin };
      const transform = presentationTransform(member, context, source);
      const actor = library.models.sourceActor(library.id, 'menu');
      actor.root.name = library.id;
      actor.root.scale.setScalar(transform.scale);
      actor.root.position.set(transform.x, transform.y, transform.z);
      return actor;
    });
    const actor = members[0];
    const root = new Group(); root.name = `${this.id}:${context}`; root.add(...members.map(member => member.root));
    return { root, mixer: actor.mixer, actions: actor.actions, members, get current() { return actor.current; },
      play(name: string, once?: boolean) { members.forEach(member => member.play(name, once)); },
      sequence(name: string, fallback?: string) { members.forEach(member => member.sequence(name, fallback)); },
      update(dt: number) { members.forEach(member => member.update(dt)); }, stop() { members.forEach(member => member.stop()); } };
  }

  selectorPortrait() {
    this.requireLive();
    const conf = this.data.sourceRows.skinConf;
    const animation = this.models.sourceAction(this.id, conf.ProfileAnim, 'ProfileAnim');
    if (!conf.PortraitCameraFile) throw new Error('Skin selector portrait camera is missing');
    return { actor: this.models.sourceActor(this.id, 'menu'), profileAction: animation.action,
      cameraFile: conf.PortraitCameraFile, binding: animation.binding };
  }

  brawlPassPopupAnimation() {
    this.requireLive();
    const conf = this.data.sourceRows.skinConf;
    const dedicated = conf.BrawlPassPopupProfileAnim?.trim();
    const field = dedicated ? 'BrawlPassPopupProfileAnim' : 'ProfileAnim';
    const reference = dedicated || conf.ProfileAnim;
    if (!reference) throw new Error(`Skin has no Brawl Pass popup pose: ${this.id}`);
    return this.models.sourceAction(this.id, reference, field);
  }

  combatActor() {
    this.requireLive();
    const scale = combatBodyScale(this.data.sourceRows.character) / COMBAT_BODY_BUILD.logicUnits;
    const actor = this.models.sourceActor(this.id, 'source');
    actor.root.scale.setScalar(scale);
    actor.root.traverse(node => { if (node instanceof Mesh) node.castShadow = false; });
    return actor;
  }

  private requireLive() { if (this.disposed) throw new Error('Skin actor library is disposed'); }
  renderFaces(renderer: WebGLRenderer) {
    this.requireLive(); this.models.renderFaces(renderer); this.companion?.renderFaces(renderer);
  }
  dispose() { if (!this.disposed) { this.disposed = true; this.companion?.dispose(); this.models.dispose(); } }
}
