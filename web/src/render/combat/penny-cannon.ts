import { Mesh, type WebGLRenderer } from 'three';
import type { Row } from '../../game/core/types';
import { combatBodyScale, COMBAT_BODY_BUILD } from './combat-body';
import { PENNY_RUNTIME_BUILD } from './penny-runtime-build';
import { ModelLibrary, type ActorManifestSource, type ActorModel, type StandaloneActorManifest } from '../actors/models';
import { NativeActorMaterial } from '../materials/native-materials';
import type { NativeAnimationManifest } from '../actors/native-animation';
import type { PresentationCompanion } from '../actors/presentation';

type PennySourceRows = { character: Row; skin: Row; skinConf: Row };
interface PennyStandaloneActor {
  id: string;
  model: string;
  animationAliases: Record<string, string>;
  sourceRowKeys: Record<keyof PennySourceRows, string>;
  sourceRows: PennySourceRows;
}
interface PennyActorManifest extends StandaloneActorManifest { actors: Record<string, PennyStandaloneActor> }
interface PennyMaterialManifest { build: { version: string; sha: string }; actors: Record<string, { model: string; modelSha256: string }> }

const ACTOR_ID = 'ArtilleryDudeTurret';
const ALIASES = { attack: 'attack', idle: 'idle', spawn: 'spawn' } as const;
const MANIFESTS = {
  actor: { path: PENNY_RUNTIME_BUILD.manifests['standalone-actor-manifest'].url, sha256: PENNY_RUNTIME_BUILD.manifests['standalone-actor-manifest'].sha256 },
  animation: { path: PENNY_RUNTIME_BUILD.manifests['native-animation-manifest'].url, sha256: PENNY_RUNTIME_BUILD.manifests['native-animation-manifest'].sha256 },
  materials: { path: PENNY_RUNTIME_BUILD.manifests['native-material-manifest'].url, sha256: PENNY_RUNTIME_BUILD.manifests['native-material-manifest'].sha256 }
} satisfies Record<string, ActorManifestSource>;
const FACES: ActorManifestSource = { path: PENNY_RUNTIME_BUILD.references.faces.url, sha256: PENNY_RUNTIME_BUILD.references.faces.sha256 };

async function checkedJson<T>(entry: ActorManifestSource): Promise<T> {
  const response = await fetch(entry.path);
  if (!response.ok) throw new Error(`Penny cannon manifest returned HTTP ${response.status}: ${entry.path}`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== entry.sha256) throw new Error(`Penny cannon manifest identity changed: ${entry.path}`);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

function validateBuild(build: { version: string; sha: string }, label: string) {
  if (build?.version !== PENNY_RUNTIME_BUILD.build.version || build?.sha !== PENNY_RUNTIME_BUILD.build.sha) throw new Error(`Penny cannon ${label} belongs to a different APK build`);
}

function validatePackage(data: PennyActorManifest, animation: NativeAnimationManifest, materials: PennyMaterialManifest) {
  validateBuild(data?.build, 'actor manifest'); validateBuild(animation?.build, 'animation manifest'); validateBuild(materials?.build, 'material manifest');
  const source = data.actors?.[ACTOR_ID], animated = animation.actors?.[ACTOR_ID], material = materials.actors?.[ACTOR_ID];
  if (!source || !animated || !material || Object.keys(data.actors).length !== 1 || Object.keys(animation.actors).length !== 1 || Object.keys(materials.actors).length !== 1) throw new Error('Penny cannon package must contain exactly its pinned actor');
  if (source.id !== ACTOR_ID || source.sourceRows?.character?.Name !== ACTOR_ID || source.sourceRowKeys?.character !== ACTOR_ID
      || source.sourceRows?.skin?.Name !== 'ArtilleryTurretDefault' || source.sourceRowKeys?.skin !== 'ArtilleryTurretDefault'
      || source.sourceRows?.skinConf?.Name !== 'ArtilleryTurretDefault' || source.sourceRowKeys?.skinConf !== 'ArtilleryTurretDefault'
      || source.sourceRows.skin.Conf !== source.sourceRows.skinConf.Name || source.sourceRows.skinConf.Character !== source.sourceRows.character.Name) throw new Error('Penny cannon source rows do not match their pinned character, skin, and configuration');
  if (source.model !== PENNY_RUNTIME_BUILD.references.model.url || material.model !== source.model || material.modelSha256 !== PENNY_RUNTIME_BUILD.references.model.sha256
      || animated.model !== source.model || animated.modelSha256 !== PENNY_RUNTIME_BUILD.references.model.sha256) throw new Error('Penny cannon model identity changed');
  if (JSON.stringify(source.animationAliases) !== JSON.stringify(ALIASES)) throw new Error('Penny cannon animation aliases changed');
  const bindings = animated.bindings;
  const expected = { idle: source.sourceRows.skinConf.IdleAnim, attack: source.sourceRows.skinConf.PrimarySkillRecoilAnim, spawn: source.sourceRows.skinConf.DeployAnim };
  for (const name of Object.keys(expected) as (keyof typeof expected)[]) {
    const binding = bindings?.[name];
    if (!binding || source.animationAliases[name] !== binding.clip || binding.reference !== expected[name] || binding.clip !== name || binding.frameCount < 1
        || !Number.isFinite(binding.frameRate) || binding.poseOnly !== (binding.frameRate === 0)) throw new Error(`Penny cannon ${name} animation binding does not match its source row`);
  }
  if (!bindings.idle.poseOnly || bindings.idle.restPose || bindings.idle.frameRate !== 0 || bindings.attack.poseOnly || bindings.spawn.poseOnly) throw new Error('Penny cannon native animation pose metadata changed');
}

export class PennyCannonLibrary {
  private readonly models = new ModelLibrary();
  private readonly pending = new Set<Promise<unknown>>();
  private readonly active = new Set<ActorModel>();
  private disposed = false;

  private constructor(readonly source: PresentationCompanion) {}

  static async load(): Promise<PennyCannonLibrary> {
    const [data, animation, materials] = await Promise.all([
      checkedJson<PennyActorManifest>(MANIFESTS.actor),
      checkedJson<NativeAnimationManifest>(MANIFESTS.animation),
      checkedJson<PennyMaterialManifest>(MANIFESTS.materials)
    ]);
    validatePackage(data, animation, materials);
    const rows = data.actors[ACTOR_ID].sourceRows;
    const source: PresentationCompanion = { id: ACTOR_ID, model: data.actors[ACTOR_ID].model, character: rows.character, skin: rows.skin,
      skinConf: rows.skinConf, animationAliases: data.actors[ACTOR_ID].animationAliases, face: null };
    const library = new PennyCannonLibrary(source);
    try {
      await library.models.loadStandalone(data, animation, FACES, MANIFESTS.materials);
      return library;
    } catch (error) {
      library.dispose();
      throw error;
    }
  }

  private assertLive() { if (this.disposed) throw new Error('Penny cannon library is disposed'); }

  async ensure(): Promise<void> {
    this.assertLive();
    const task = this.models.ensure([ACTOR_ID]); this.pending.add(task);
    try { await task; this.assertLive(); }
    finally { this.pending.delete(task); }
  }

  instantiate(): ActorModel {
    this.assertLive();
    const scale = combatBodyScale(this.source.character) / COMBAT_BODY_BUILD.logicUnits;
    const actor = this.models.sourcePresentation(ACTOR_ID);
    try {
      actor.root.traverse(node => {
        if (!(node instanceof Mesh)) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material])
          if (material instanceof NativeActorMaterial) this.models.materials.setContext(material, 'source');
      });
      actor.root.scale.setScalar(scale);
    } catch (error) { actor.stop(); throw error; }
    const stop = actor.stop;
    this.active.add(actor);
    actor.stop = () => { if (this.active.delete(actor)) stop(); };
    return actor;
  }

  renderFaces(renderer: WebGLRenderer) { this.assertLive(); this.models.renderFaces(renderer); }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const actor of [...this.active]) actor.stop();
    const release = () => this.models.dispose();
    if (this.pending.size) void Promise.allSettled([...this.pending]).then(release); else release();
  }
}
