import { AnimationAction, AnimationClip, AnimationMixer, Box3, Group, LoopOnce, LoopRepeat, Mesh, MeshToonMaterial, Object3D, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { NativeFaceLibrary, type NativeFaceInstance } from './native-faces';
import { NATIVE_ANIMATION_BUILD, nativeAnimationClip, configureNativeAction, sourceAnimationAction, type NativeAnimationManifest } from './native-animation';
import { NativeActorMaterial, NativeMaterialLibrary, type NativeMaterialContext } from '../materials/native-materials';
import type { GameData } from '../../game/core/types';
import type { BrawlerData } from '../../game/core/types';
import { PRESENTATION_BUILD, hasPresentationCompanion, presentationTransform, type PresentationCompanion, type PresentationContext, type PresentationManifest, type PresentationSource } from './presentation';
import { combatBodyScale, COMBAT_BODY_BUILD } from '../combat/combat-body';
import {validateEffectActorModel} from '../effects/effect-attachment';

const PROP_ROOTS: Record<string, string> = { default_wall1: 'Rock_2', default_grass: 'grass_1', default_gem_spawn: 'mine_gem_spawn' };
const ENVIRONMENT_MATERIALS = '/assets/materials/environment.json';
export function sourceToonMaterial(source: Pick<MeshToonMaterial, 'name' | 'map' | 'color' | 'transparent' | 'opacity' | 'alphaTest' | 'side' | 'depthWrite' | 'blending'>) {
  return new MeshToonMaterial({ name: source.name, map: source.map, color: source.color, transparent: source.transparent, opacity: source.opacity, alphaTest: source.alphaTest, side: source.side, depthWrite: source.depthWrite, blending: source.blending });
}

function posedCharacterBounds(object: Object3D): Box3 {
  const bounds = new Box3(), meshBounds = new Box3(), point = new Vector3();
  object.traverse(node => {
    if (!(node instanceof Mesh) || !node.visible) return;
    meshBounds.makeEmpty();
    const position = node.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld);
      if (![point.x, point.y, point.z].every(Number.isFinite)) throw new Error(`Nonfinite posed vertex: ${node.name}`);
      meshBounds.expandByPoint(point);
    }
    if (meshBounds.max.y >= 0) bounds.union(meshBounds);
  });
  return bounds;
}

export interface ActorModel {
  root: Group;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  current: string;
  face?: NativeFaceInstance;
  members: ActorModel[];
  play(name: string, once?: boolean): void;
  sequence(name: string, fallback?: string): void;
  update(dt: number): void;
  stop(): void;
}

export interface StandaloneActorManifest { build: { version: string; sha: string }; actors: Record<string, { id: string; model: string; animationAliases: Record<string, string> }> }
export interface ActorManifestSource { path: string; sha256: string }

export class ModelLibrary {
  readonly models = new Map<string, GLTF>();
  readonly faces = new NativeFaceLibrary();
  readonly materials = new NativeMaterialLibrary();
  readonly environmentMaterials = new NativeMaterialLibrary();
  private readonly loader = new GLTFLoader();

  private paths = new Map<string, string>();
  private pending = new Map<string, Promise<void>>();
  private aliases = new Map<string, Record<string, string>>();
  private brawlers = new Map<string, BrawlerData>();
  private presentationData: PresentationManifest | null = null;
  private readonly combatPets = new Map<string, PresentationCompanion>();
  private animationData: NativeAnimationManifest | null = null;

  registerPaths(paths: Record<string, string>) {
    for (const [id, path] of Object.entries(paths)) this.paths.set(id, path);
  }

  async extendEnvironments(build: GameData['build'], paths: Record<string, string>, manifest: ActorManifestSource) {
    for (const [id, path] of Object.entries(paths)) if (this.paths.has(id) && this.paths.get(id) !== path) throw new Error(`Environment model path changed: ${id}`);
    await this.environmentMaterials.load(build, manifest.path, manifest.sha256, true);
    for (const id of Object.keys(paths)) this.environmentMaterials.require(id);
    this.registerPaths(paths);
  }

  async loadStandalone(data: StandaloneActorManifest, animation: NativeAnimationManifest, faces: ActorManifestSource, materials: ActorManifestSource) {
    if (data.build.version !== PRESENTATION_BUILD.version || data.build.sha !== PRESENTATION_BUILD.fingerprint || animation.build.version !== data.build.version || animation.build.sha !== data.build.sha) throw new Error('Standalone actor package belongs to a different APK build');
    if (this.animationData || this.models.size) throw new Error('Actor library is already initialized');
    for (const [id, actor] of Object.entries(data.actors)) if (actor.id !== id || !animation.actors[id]?.bindings.idle || animation.actors[id].model !== actor.model) throw new Error(`Standalone actor bindings are incomplete: ${id}`);
    const acquisitions = await Promise.allSettled([this.faces.load(data.build, faces.path, faces.sha256), this.materials.load(data.build, materials.path, materials.sha256)]);
    const failure = acquisitions.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    for (const id of Object.keys(data.actors)) this.materials.require(id);
    this.animationData = animation; this.paths = new Map(Object.entries(data.actors).map(([id, actor]) => [id, actor.model]));
    this.aliases = new Map(Object.entries(data.actors).map(([id, actor]) => [id, actor.animationAliases]));
  }

  async load(data: GameData, onProgress: (loaded: number, total: number) => void, selected = data.roster[0].id) {
    if (data.build.version !== PRESENTATION_BUILD.version || data.build.sha !== PRESENTATION_BUILD.fingerprint) throw new Error('Native presentation data belongs to a different APK build');
    this.brawlers = new Map(data.roster.map(brawler => [brawler.id, brawler]));
    const animationPromise = (async () => {
      const response = await fetch(NATIVE_ANIMATION_BUILD.manifest);
      if (!response.ok) throw new Error('Native animation intervals are missing. Run extract_animation_intervals.py.');
      const animations: NativeAnimationManifest = await response.json();
      if (animations.build.version !== NATIVE_ANIMATION_BUILD.version || animations.build.sha !== NATIVE_ANIMATION_BUILD.fingerprint || animations.build.version !== data.build.version || animations.build.sha !== data.build.sha) throw new Error('Native animation intervals belong to a different APK build');
      for (const actor of data.roster) if (!animations.actors[actor.id]?.bindings.idle) throw new Error(`Native animation intervals are unresolved: ${actor.id}`);
      return animations;
    })();
    const facesPromise = this.faces.load(data.build);
    const materialsPromise = this.materials.load(data.build);
    const environmentPromise = this.environmentMaterials.load(data.build, ENVIRONMENT_MATERIALS);
    const presentationPromise = (async () => {
      const response = await fetch('/assets/presentation-actors.json');
      if (!response.ok) throw new Error('Native companion manifest is missing. Run extract_presentation_actors.py.');
      const presentation: PresentationManifest = await response.json();
      if (presentation.build.version !== data.build.version || presentation.build.sha !== data.build.sha) throw new Error('Companion data belongs to a different APK build');
      for (const [owner, id] of Object.entries(presentation.owners)) {
        if (!this.brawlers.has(owner) || !presentation.actors[id]) throw new Error(`Unresolved native companion binding: ${owner}/${id}`);
      }
      for (const [id, actor] of Object.entries(presentation.actors)) if (actor.id !== id) throw new Error(`Native companion identity mismatch: ${id}`);
      return presentation;
    })();
    const [animations, , , , presentation] = await Promise.all([animationPromise, facesPromise, materialsPromise, environmentPromise, presentationPromise]);
    this.animationData = animations;
    for (const brawler of data.roster) this.materials.require(brawler.id);
    for (const id of Object.keys(data.environmentModels)) this.environmentMaterials.require(id);
    this.aliases = new Map(data.roster.map(b => [b.id, b.animationAliases ?? {}]));
    this.paths = new Map([...data.roster.map(b => [b.id, b.model] as [string, string]), ...data.pets.map(p => [p.id, p.model] as [string, string]), ...['default_wall1', 'default_grass', 'default_crate', 'default_gem_spawn', 'crate_renamed_powerup'].map(id => [id, `/assets/models/${id}.glb`] as [string, string]), ...Object.entries(data.environmentModels)]);
    for (const [id, actor] of Object.entries(presentation.actors)) {
      this.materials.require(id);
      if (!animations.actors[id]?.bindings.idle) throw new Error(`Native companion animation intervals are unresolved: ${id}`);
      this.paths.set(id, actor.model); this.aliases.set(id, actor.animationAliases);
    }
    this.presentationData = presentation;
    this.combatPets.clear();
    for (const pet of data.pets) {
      const candidates = Object.values(presentation.actors).filter(actor => actor.character.Name === pet.character.Name && actor.skin?.Name === pet.character.DefaultSkin);
      const source = candidates[0];
      if (candidates.length !== 1 || Object.keys(source.character).length !== Object.keys(pet.character).length || Object.entries(pet.character).some(([key, value]) => source.character[key] !== value)) throw new Error(`Native summoned character binding is unresolved: ${pet.id}`);
      this.combatPets.set(pet.id, source);
    }
    await this.ensure([selected], onProgress);
  }

  arenaModelIds(includeSummons = false): string[] {
    return ['default_wall1', 'default_grass', 'default_crate', 'default_gem_spawn', 'crate_renamed_powerup',
      ...(includeSummons ? [...this.combatPets.values()].map(p => p.id) : [])];
  }

  async ensure(ids: string[], onProgress: (loaded: number, total: number) => void = () => {}) {
    const unique = [...new Set(ids.flatMap(id => this.presentationData?.owners[id] ? [id, this.presentationData.owners[id]] : [id]))];
    let loaded = 0;
    for (let index = 0; index < unique.length; index += 3) {
      await Promise.all(unique.slice(index, index + 3).map(async id => {
        if (!this.models.has(id)) {
          let pending = this.pending.get(id);
          if (!pending) {
            const path = this.paths.get(id);
            if (!path) throw new Error(`Model path is unresolved: ${id}`);
            pending = this.loadModel(id, path).finally(() => this.pending.delete(id));
            this.pending.set(id, pending);
          }
          await pending;
        }
        onProgress(++loaded, unique.length);
      }));
    }
  }

  private async loadModel(id: string, path: string) {
    const native = this.animationData?.actors[id];
    const environment = this.environmentMaterials.modelIdentity(id);
    const identity = native ?? environment;
    let gltf: GLTF;
    if (identity) {
      if (identity.model !== path) throw new Error(`Native model path changed: ${id}`);
      const response = await fetch(path);
      if (!response.ok) throw new Error(`Native animation model ${id}: HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
      if (digest !== identity.modelSha256) throw new Error(`Native ${native ? 'animation' : 'environment'} model identity changed: ${id}`);
      gltf = await this.loader.parseAsync(bytes, path.slice(0, path.lastIndexOf('/') + 1));
      const originals = new Map(gltf.animations.map(clip => [clip.name, clip]));
      if (native) {
      gltf.animations = Object.entries(native.bindings).map(([alias, binding]) => {
        const source = originals.get(binding.clip) ?? (binding.restPose || binding.noOp ? new AnimationClip(binding.clip, binding.frameRate ? (binding.frameCount - 1) / binding.frameRate : 0, []) : undefined);
        if (!source) throw new Error(`Native animation source clip is missing: ${id}/${alias}/${binding.clip}`);
        return nativeAnimationClip(source, alias, binding);
      });
      }
    } else gltf = await this.loader.loadAsync(path);
    await this.materials.ensure(id);
    const nativeMaterials = this.materials.apply(id, gltf.scene, native?.modelSha256);
    gltf.scene.traverse(object => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const replacements = materials.map(material => {
        if (nativeMaterials) return material;
        const replacement = sourceToonMaterial(material as MeshToonMaterial);
        replacement.userData = structuredClone(material.userData);
        return replacement;
      });
      object.material = Array.isArray(object.material) ? replacements : replacements[0];
      object.castShadow = materials.some(material => !material.transparent);
      object.receiveShadow = true;
      object.frustumCulled = false;
    });
    if (environment) {
      await this.environmentMaterials.ensure(id);
      this.environmentMaterials.apply(id, gltf.scene, environment.modelSha256, 'source');
      gltf.scene.traverse(node => {
        if (node instanceof Mesh) node.castShadow = (Array.isArray(node.material) ? node.material : [node.material]).some(material => !material.transparent);
      });
    }
    await this.faces.ensure(id);
    this.faces.validateModel(id, gltf.scene);
    validateEffectActorModel(id,gltf.scene,native?.modelSha256);
    this.models.set(id, gltf);
  }

  private instantiate(id: string, context: NativeMaterialContext = 'menu'): ActorModel {
    const source = this.models.get(id);
    if (!source) throw new Error(`Model not loaded: ${id}`);
    const object = clone(source.scene), root = new Group();
    const ownedMaterials = new Set<NativeActorMaterial>(), replacements = new Map<NativeActorMaterial, NativeActorMaterial>();
    object.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const cloneMaterial = (material: import('three').Material) => {
        if (!(material instanceof NativeActorMaterial)) return material;
        let copy = replacements.get(material);
        if (!copy) { copy = material.clone(); this.materials.setContext(copy, context); replacements.set(material, copy); ownedMaterials.add(copy); }
        return copy;
      };
      node.material = Array.isArray(node.material) ? node.material.map(cloneMaterial) : cloneMaterial(node.material);
      node.onBeforeRender = (_renderer, _scene, _camera, _geometry, material) => {
        if (material instanceof NativeActorMaterial) {
          material.uniforms.nativeInstanceMatrix.value.copy(root.matrixWorld);
          material.uniforms.nativeInstanceInverse.value.copy(root.matrixWorld).invert();
        }
      };
    });
    root.userData.sourceActorId=id;root.userData.sourceModelSha256=this.animationData?.actors[id]?.modelSha256;
    root.add(object);
    const mixer = new AnimationMixer(object);
    const actions = new Map(source.animations.map(clip => [clip.name, mixer.clipAction(clip)]));
    const bindings = this.animationData?.actors[id]?.bindings;
    for (const [name, canonical] of Object.entries(bindings ? {} : this.aliases.get(id) ?? {})) {
      const action = actions.get(canonical);
      if (action) actions.set(name, action);
    }
    if (bindings) for (const [name, action] of actions) configureNativeAction(action, bindings[name]);
    actions.get('idle')?.play();
    mixer.update(0);
    object.updateMatrixWorld(true);
    let pendingLoop: string | null = null;
    let transitionFade: number | undefined;
    const actor: ActorModel = { root, mixer, actions, current: 'idle', members: [], play(name, once = false) {
      pendingLoop = null;
      if (actor.current === name || !actions.has(name)) return;
      const next = actions.get(name)!;
      const previous = actions.get(actor.current);
      const fadeOut = transitionFade ?? bindings?.[actor.current]?.fadeSeconds ?? 0.12;
      if (previous) { if (fadeOut > 0) previous.fadeOut(fadeOut); else previous.stop(); }
      next.reset();
      if (bindings) configureNativeAction(next, bindings[name], once);
      else { next.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity); next.clampWhenFinished = once; }
      const fadeIn = transitionFade ?? bindings?.[name]?.fadeSeconds ?? 0.12;
      if (fadeIn > 0) next.fadeIn(fadeIn); else next.setEffectiveWeight(1);
      next.play();
      actor.current = name;
    }, sequence(name, fallback = 'idle') {
      const loop = actions.has(name + 'Loop') ? name + 'Loop' : actions.has(fallback) ? fallback : 'idle';
      if (actions.has(name)) { actor.play(name, true); pendingLoop = loop; }
      else actor.play(loop);
    }, update(dt) {
      const action = actions.get(actor.current);
      if (pendingLoop && action && (action.getClip().duration - action.time) <= dt * mixer.timeScale * Math.abs(action.getEffectiveTimeScale())) {
        const next = pendingLoop; pendingLoop = null; transitionFade = bindings ? 0 : undefined; actor.play(next); transitionFade = undefined;
      }
      mixer.update(dt);
      for (const material of ownedMaterials) material.uniforms.nativeTime.value = mixer.time;
    }, stop() { pendingLoop = null; mixer.stopAllAction(); actor.face?.dispose(); for (const material of ownedMaterials) material.dispose(); ownedMaterials.clear(); } };
    mixer.addEventListener('finished', event => {
      if (pendingLoop && event.action === actions.get(actor.current)) { const next = pendingLoop; pendingLoop = null; transitionFade = bindings ? 0 : undefined; actor.play(next); transitionFade = undefined; }
    });
    actor.face = this.faces.create(id, object, () => ({ current: actor.current, time: mixer.time, actions }));
    return actor;
  }

  renderFaces(renderer: WebGLRenderer) { this.faces.render(renderer); }

  sourcePresentation(id: string): ActorModel { return this.instantiate(id, 'menu'); }

  sourceActor(id: string, context: NativeMaterialContext): ActorModel { return this.instantiate(id, context); }
  sourceAction(id: string, reference: string, field: string) {
    return sourceAnimationAction(this.animationData?.actors[id], reference, field);
  }

  dispose() {
    this.faces.dispose(); this.materials.dispose(); this.environmentMaterials.dispose();
    const geometries = new Set<import('three').BufferGeometry>(), materials = new Set<import('three').Material>();
    for (const model of this.models.values()) model.scene.traverse(node => {
      if (!(node instanceof Mesh)) return;
      geometries.add(node.geometry); for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
    });
    for (const geometry of geometries) geometry.dispose(); for (const material of materials) material.dispose(); this.models.clear();
  }

  presentation(id: string, context: PresentationContext): ActorModel {
    const brawler = this.brawlers.get(id);
    if (!brawler) throw new Error(`Native presentation brawler is unresolved: ${id}`);
    const sources: PresentationSource[] = [brawler];
    if (hasPresentationCompanion(brawler, context)) {
      const companion = this.presentationData?.actors[this.presentationData.owners[id]];
      if (!companion) throw new Error(`Native companion is unresolved: ${id}/${context}`);
      sources.push(companion);
    }
    const members = sources.map(source => {
      const transform = presentationTransform(source, context, brawler), actor = this.instantiate(source.id);
      actor.root.name = source.id;
      actor.root.scale.setScalar(transform.scale);
      actor.root.position.set(transform.x, transform.y, transform.z);
      return actor;
    });
    const root = new Group(); root.name = `${id}:${context}`; root.add(...members.map(actor => actor.root));
    const primary = members[0];
    return { root, mixer: primary.mixer, actions: primary.actions, members, get current() { return primary.current; },
      play(name, once) { members.forEach(actor => actor.play(name, once)); },
      sequence(name, fallback) { members.forEach(actor => actor.sequence(name, fallback)); },
      update(dt) { members.forEach(actor => actor.update(dt)); }, stop() { members.forEach(actor => actor.stop()); }
    };
  }

  combatActor(id: string): ActorModel {
    const source = this.brawlers.get(id);
    if (!source) throw new Error(`Native combat body character is unresolved: ${id}`);
    const scale = combatBodyScale(source.character) / COMBAT_BODY_BUILD.logicUnits;
    const actor = this.instantiate(id, 'source');
    actor.root.scale.setScalar(scale);
    actor.root.traverse(node => { if (node instanceof Mesh) node.castShadow = false; });
    return actor;
  }

  combatPetSource(kind: string) {
    const source = this.combatPets.get(kind);
    if (!source) throw new Error(`Native summoned character is unresolved: ${kind}`);
    return source;
  }

  summonedActor(kind: string): ActorModel {
    const source = this.combatPetSource(kind), actor = this.instantiate(source.id, 'source');
    actor.root.scale.setScalar(combatBodyScale(source.character) / COMBAT_BODY_BUILD.logicUnits);
    actor.root.traverse(node => { if (node instanceof Mesh) node.castShadow = false; });
    return actor;
  }

  actor(id: string, height = 1.7): ActorModel {
    const actor = this.instantiate(id, 'source'), object = actor.root.children[0];
    const bounds = posedCharacterBounds(object), size = bounds.getSize(new Vector3());
    if (!Number.isFinite(size.y) || size.y <= 0) throw new Error(`Invalid model bounds: ${id}`);
    const scale = height / size.y;
    object.scale.multiplyScalar(scale);
    object.position.set(-(bounds.min.x + bounds.max.x) / 2 * scale, -bounds.min.y * scale, -(bounds.min.z + bounds.max.z) / 2 * scale);
    return actor;
  }

  prop(id: string, submesh?: string, normalize = true, requireSubmesh = false): Group {
    const source = this.models.get(id);
    if (!source) throw new Error(`Prop not loaded: ${id}`);
    let chosen: Object3D = source.scene;
    if (submesh) {
      const selected = source.scene.getObjectByName(submesh);
      if (!selected && requireSubmesh) throw new Error(`Source prop submesh is missing: ${id}/${submesh}`);
      chosen = selected ?? source.scene.children.find(c => !/destroyed/i.test(c.name)) ?? source.scene;
    }
    else if (PROP_ROOTS[id]) chosen = source.scene.getObjectByName(PROP_ROOTS[id]) ?? source.scene.children[0];
    else if (id.startsWith('env_') && normalize) chosen = source.scene.children.find(c => !/destroyed|_low|_glow/i.test(c.name)) ?? source.scene;
    else if (id === 'default_crate') chosen = source.scene.children.find(c => !/destroyed/i.test(c.name)) ?? source.scene;
    const root = new Group();
    const object = chosen.clone(true);
    object.rotation.x -= Math.PI / 2;
    root.add(object);
    if (!normalize) return root;
    root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(root);
    const size = bounds.getSize(new Vector3());
    const scale = id === 'default_gem_spawn' ? 1 : 0.97 / Math.max(size.x, size.z, 0.01);
    object.scale.multiplyScalar(scale);
    object.position.multiplyScalar(scale);
    object.position.y -= bounds.min.y * scale;
    return root;
  }
}
