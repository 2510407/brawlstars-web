import { Mesh, type WebGLRenderer } from 'three';
import { TRAINING_MODE_SOURCE } from '../../game/modes/training-mode';
import type { GameData, TrainingTarget } from '../../game/core/types';
import { COMBAT_BODY_BUILD, combatBodyScale } from '../combat/combat-body';
import type { NativeAnimationManifest } from './native-animation';
import { ModelLibrary, type ActorManifestSource, type ActorModel, type StandaloneActorManifest } from './models';
import { TRAINING_TARGET_ACTORS_BUILD } from './training-target-actor-build';

const ACTOR_IDS = ['MeleeFastBotDefault', 'MeleeBotDefault', 'BossBotDefault', 'RangedBotDefault'] as const;
const MANIFEST_NAMES = ['standalone-manifest.json', 'native-animation-manifest.json', 'native-face-manifest.json', 'native-material-manifest.json'] as const;
type TrainingActorId = typeof ACTOR_IDS[number];
type TrainingBundle = {
  schemaVersion: number;
  kind: string;
  releaseId: string;
  build: { version: string; sha: string };
  apkSha256: string;
  sourcePublicationSha256: string;
  actorIds: string[];
  actors: Record<TrainingActorId, {
    package: string;
    packageSha256: string;
    characterId: string;
    characterInstanceId: number;
    sourceCharacterId: string;
    sourceCharacterScale: string;
    faceStatus: string;
  }>;
  manifests: Record<typeof MANIFEST_NAMES[number], ActorManifestSource>;
  files: Record<string, { sha256: string; bytes: number }>;
};
interface TrainingActorPackage {
  apkSha256: string;
  build: GameData['build'];
  id: TrainingActorId;
  brawlerId: string;
  sourceRows: { character: Record<string, string>; skin: Record<string, string>; skinConf: Record<string, string> };
  faces: { status: string };
}

async function checkedJson<T>(entry: ActorManifestSource, label: string): Promise<T> {
  const response = await fetch(entry.path);
  if (!response.ok) throw new Error(`Training target actor ${label}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (actual !== entry.sha256) throw new Error(`Training target actor ${label} identity changed`);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

function sameBuild(build: GameData['build']) {
  return build?.version === TRAINING_MODE_SOURCE.buildVersion && build.sha === TRAINING_MODE_SOURCE.buildFingerprint;
}

function actorIdForCharacter(characterId: string) {
  const source = Object.values(TRAINING_MODE_SOURCE.dummyRows).find(row => row.characterId === characterId);
  return source?.actorPackageId ?? null;
}

function sourceDummyForActor(actorId: string) {
  const found = Object.entries(TRAINING_MODE_SOURCE.dummyRows).find(([, row]) => row.actorPackageId === actorId);
  return found ? { characterInstanceId: Number(found[0]), characterId: found[1].characterId } : null;
}

export class TrainingTargetActorLibrary {
  private readonly models = new ModelLibrary();
  private readonly active = new Set<ActorModel>();
  private disposed = false;

  private constructor(private readonly bundle: TrainingBundle, private readonly packages: Record<TrainingActorId, TrainingActorPackage>) {}

  static async load(game: GameData) {
    if (!sameBuild(game.build) || game.build.version !== TRAINING_TARGET_ACTORS_BUILD.buildVersion || game.build.sha !== TRAINING_TARGET_ACTORS_BUILD.buildFingerprint) {
      throw new Error('Training target actors belong to a different APK build');
    }
    const bundle = await checkedJson<TrainingBundle>({ path: TRAINING_TARGET_ACTORS_BUILD.path, sha256: TRAINING_TARGET_ACTORS_BUILD.sha256 }, 'bundle');
    if (bundle.schemaVersion !== 1 || bundle.kind !== 'native-training-target-actors'
      || bundle.releaseId !== TRAINING_TARGET_ACTORS_BUILD.releaseId
      || bundle.sourcePublicationSha256 !== TRAINING_TARGET_ACTORS_BUILD.sourcePublicationSha256
      || bundle.apkSha256 !== TRAINING_MODE_SOURCE.apkSha256 || !sameBuild(bundle.build)
      || JSON.stringify(bundle.actorIds) !== JSON.stringify(ACTOR_IDS)
      || JSON.stringify(bundle.actorIds) !== JSON.stringify(TRAINING_TARGET_ACTORS_BUILD.actorIds)) {
      throw new Error('Training target actor bundle identity changed');
    }
    const prefix = TRAINING_TARGET_ACTORS_BUILD.path.slice(0, TRAINING_TARGET_ACTORS_BUILD.path.lastIndexOf('/') + 1);
    for (const path of Object.values(bundle.manifests).map(value => value.path).concat(Object.values(bundle.actors).map(value => value.package))) {
      if (!path.startsWith(prefix)) throw new Error('Training target actor asset escaped its immutable bundle');
    }
    const packages = {} as Record<TrainingActorId, TrainingActorPackage>;
    await Promise.all(ACTOR_IDS.map(async actorId => {
      const entry = bundle.actors[actorId], mapping = sourceDummyForActor(actorId);
      if (!entry || !mapping || entry.faceStatus !== 'no-source-binding' || entry.characterId !== mapping.characterId
        || entry.characterInstanceId !== mapping.characterInstanceId) {
        throw new Error(`Training actor to CharacterDataRef binding changed: ${actorId}`);
      }
      const data = await checkedJson<TrainingActorPackage>({ path: entry.package, sha256: entry.packageSha256 }, `${actorId} package`);
      const rows = data.sourceRows;
      if (data.id !== actorId || data.brawlerId !== '' || data.apkSha256 !== TRAINING_MODE_SOURCE.apkSha256 || !sameBuild(data.build)
        || data.faces?.status !== 'no-source-binding'
        || rows.skin?.Name !== actorId || rows.skin?.Conf !== actorId || rows.skinConf?.Name !== actorId
        || rows.skinConf?.Character.split(';')[0] !== rows.character?.Name
        || rows.character?.Name !== entry.sourceCharacterId || rows.character?.Scale !== entry.sourceCharacterScale) {
        throw new Error(`Training actor source package changed: ${actorId}`);
      }
      const targetCharacter = game.schemas?.characters[mapping.characterId];
      if (!targetCharacter || targetCharacter.Name !== mapping.characterId || Number(targetCharacter.InstanceID) !== mapping.characterInstanceId
        || targetCharacter.DefaultSkin !== actorId || targetCharacter.Scale !== rows.character.Scale) {
        throw new Error(`Training dummy source row and actor model disagree: ${actorId}`);
      }
      packages[actorId] = data;
    }));

    const [standalone, animation, faces, materials] = await Promise.all([
      checkedJson<StandaloneActorManifest>(bundle.manifests[MANIFEST_NAMES[0]], MANIFEST_NAMES[0]),
      checkedJson<NativeAnimationManifest>(bundle.manifests[MANIFEST_NAMES[1]], MANIFEST_NAMES[1]),
      checkedJson<{ build: GameData['build']; actors: Record<string, unknown> }>(bundle.manifests[MANIFEST_NAMES[2]], MANIFEST_NAMES[2]),
      checkedJson<{ build: GameData['build']; actors: Record<string, { model: string; modelSha256: string }>; textures: Record<string, unknown> }>(bundle.manifests[MANIFEST_NAMES[3]], MANIFEST_NAMES[3]),
    ]);
    if (!sameBuild(standalone.build) || !sameBuild(animation.build) || !sameBuild(faces.build) || !sameBuild(materials.build)
      || JSON.stringify(Object.keys(standalone.actors).sort()) !== JSON.stringify([...ACTOR_IDS].sort())
      || JSON.stringify(Object.keys(animation.actors).sort()) !== JSON.stringify([...ACTOR_IDS].sort())
      || JSON.stringify(Object.keys(materials.actors).sort()) !== JSON.stringify([...ACTOR_IDS].sort())
      || Object.keys(faces.actors).length !== 0) {
      throw new Error('Training target actor manifests do not contain the four pinned source actors');
    }
    for (const actorId of ACTOR_IDS) {
      const model = standalone.actors[actorId], anim = animation.actors[actorId], material = materials.actors[actorId];
      if (!model || !anim || !material || !anim.bindings.idle || model.id !== actorId
        || model.model !== anim.model || anim.model !== material.model
        || anim.modelSha256 !== material.modelSha256
        || !model.animationAliases.idle || !anim.bindings.walk) {
        throw new Error(`Training actor model, material, or animation binding changed: ${actorId}`);
      }
    }

    const library = new TrainingTargetActorLibrary(bundle, packages);
    try {
      await library.models.loadStandalone(standalone, animation, bundle.manifests[MANIFEST_NAMES[2]], bundle.manifests[MANIFEST_NAMES[3]]);
      await library.models.ensure([...ACTOR_IDS]);
      for (const actorId of ACTOR_IDS) {
        const material = library.models.materials.modelIdentity(actorId);
        if (!material || material.modelSha256 !== animation.actors[actorId].modelSha256) throw new Error(`Training actor material identity changed: ${actorId}`);
      }
      return library;
    } catch (error) {
      library.dispose();
      throw error;
    }
  }

  instantiate(target: TrainingTarget): ActorModel {
    if (this.disposed) throw new Error('Training target actors are disposed');
    const actorId = target.actorPackageId as TrainingActorId;
    const entry = this.bundle.actors[actorId], packageData = this.packages[actorId];
    if (!entry || !packageData || target.characterId !== entry.characterId
      || target.characterInstanceId !== entry.characterInstanceId
      || actorIdForCharacter(target.characterId) !== actorId
      || target.character.DefaultSkin !== actorId || target.character.Scale !== packageData.sourceRows.character.Scale) {
      throw new Error(`Training target actor binding changed: ${target.characterId}/${target.characterInstanceId}/${target.actorPackageId}`);
    }
    const actor = this.models.sourceActor(actorId, 'source');
    try {
      actor.root.scale.setScalar(combatBodyScale(target.character) / COMBAT_BODY_BUILD.logicUnits);
      actor.root.traverse(node => { if (node instanceof Mesh) node.castShadow = false; });
      const stop = actor.stop;
      this.active.add(actor);
      actor.stop = () => { if (this.active.delete(actor)) stop(); };
      return actor;
    } catch (error) {
      actor.stop();
      throw error;
    }
  }

  renderFaces(renderer: WebGLRenderer) {
    if (this.disposed) throw new Error('Training target actors are disposed');
    this.models.renderFaces(renderer);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const actor of [...this.active]) actor.stop();
    this.models.dispose();
  }
}
