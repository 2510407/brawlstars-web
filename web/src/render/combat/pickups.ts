import { AnimationMixer, Group, LinearFilter, Mesh, Texture, type Material, type Camera } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { GameData, MatchMode, Pickup, Row } from '../../game/core/types';
import { CombatClip, CombatGraphLibrary, type CombatGraph } from './combat-clip';
import { NativeMaterialLibrary } from '../materials/native-materials';
import { nativeAnimationClip, type NativeAnimationBinding } from '../actors/native-animation';

export const PICKUP_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  manifest: '/assets/pickups/manifest.json', materials: '/assets/materials/pickups.json',
  kinds: { gem: 'Point', power: 'BattleRoyaleBuff' },
} as const;
const VIEW = { pixels: 1 / 50, floor: 0.045, shadowOrder: 0, glowOrder: 1, bodyOrder: 100 } as const;
type Kind = Pickup['kind'];
interface ModelSource { model: string; modelSha256: string; source: string; animation: { clip: string; frameCount: number; frameRate: number } }
export interface PickupManifest {
  build: GameData['build']; items: Record<Kind, { logic: Row; skin: Row; models: Record<string, string> }>;
  models: Record<string, ModelSource>; themeOverrides: Record<string, string>;
  graphs: Record<string, { path: string; sha256: string; sourceSha256: string }>;
}
interface Instance { root: Group; kind: Kind; displays: { display: CombatClip; ground: boolean; order: number }[]; mixer?: AnimationMixer; duration?: number }

function releaseModel(model: GLTF) {
  const materials = new Set<Material>();
  model.scene.traverse(node => { if (node instanceof Mesh) { node.geometry.dispose(); (Array.isArray(node.material) ? node.material : [node.material]).forEach(material => materials.add(material)); } });
  materials.forEach(material => material.dispose());
}

export function validatePickupManifest(manifest: PickupManifest, build: GameData['build']) {
  if (manifest.build?.version !== PICKUP_BUILD.version || manifest.build.sha !== PICKUP_BUILD.fingerprint || build.version !== manifest.build.version || build.sha !== manifest.build.sha) throw new Error('Pickup resources belong to a different APK build');
  for (const kind of ['gem', 'power'] as const) {
    const item = manifest.items?.[kind], expected = PICKUP_BUILD.kinds[kind];
    if (!item || item.logic.Name !== expected || item.logic.Type !== expected || item.skin.Name !== expected || item.skin.LogicItem !== expected || item.logic.Disabled || item.skin.Disabled || item.skin.Layer !== 'Above') throw new Error(`Pickup source binding is unresolved: ${kind}`);
    for (const field of ['ExportName', 'ExportNameEnemy', 'ShadowExportName', 'GroundGlowExportName']) if (item.skin[field] && !manifest.graphs?.[item.skin.FileName]) throw new Error(`Pickup graph is unresolved: ${kind}/${field}`);
    for (const field of ['SCW', 'SCWEnemy', 'SCWTopLayer']) if (item.skin[field] && (item.models[field] !== item.skin[field] || !manifest.models?.[item.models[field]])) throw new Error(`Pickup model is unresolved: ${kind}/${field}`);
  }
  for (const [key, model] of Object.entries(manifest.models ?? {})) {
    if (model.source !== key || !model.model.startsWith('/assets/pickups/models/') || !/^[a-f0-9]{64}$/.test(model.modelSha256) || !model.animation?.clip || !Number.isInteger(model.animation.frameCount) || model.animation.frameCount < 2 || !Number.isFinite(model.animation.frameRate) || model.animation.frameRate <= 0) throw new Error(`Pickup model metadata is invalid: ${key}`);
  }
  for (const [theme, model] of Object.entries(manifest.themeOverrides ?? {})) if (!manifest.models[model]) throw new Error(`Pickup theme override is unresolved: ${theme}`);
}

async function bytes(path: string, expected?: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Pickup acquisition: HTTP ${response.status} ${path}`);
  const raw = await response.arrayBuffer();
  if (expected) {
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map(v => v.toString(16).padStart(2, '0')).join('');
    if (sha !== expected) throw new Error(`Pickup resource identity changed: ${path}`);
  }
  return raw;
}

export class PickupGraphics {
  private manifest: PickupManifest | null = null;
  private loading: Promise<void> | null = null;
  private readonly materials = new NativeMaterialLibrary();
  private readonly graphs = new Map<string, CombatGraphLibrary>();
  private readonly models = new Map<string, GLTF>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly prepared = new Set<Kind>();
  private readonly instances = new Map<number, Instance>();
  private disposed = false;

  private async load(data: GameData) {
    if (this.disposed) throw new Error('Pickup graphics are disposed');
    if (this.manifest) { validatePickupManifest(this.manifest, data.build); return; }
    if (!this.loading) this.loading = (async () => {
      const manifest = JSON.parse(new TextDecoder().decode(await bytes(PICKUP_BUILD.manifest))) as PickupManifest;
      validatePickupManifest(manifest, data.build);
      await this.materials.load(data.build, PICKUP_BUILD.materials);
      if (this.disposed) { this.materials.dispose(); throw new Error('Pickup acquisition ended after disposal'); }
      this.manifest = manifest;
    })().finally(() => { this.loading = null; });
    await this.loading;
  }

  private async graph(source: string) {
    if (this.graphs.has(source)) return;
    const key = 'graph:' + source;
    if (!this.pending.has(key)) this.pending.set(key, (async () => {
      const entry = this.manifest!.graphs[source];
      const graph = JSON.parse(new TextDecoder().decode(await bytes(entry.path, entry.sha256))) as CombatGraph;
      if (graph.build?.version !== this.manifest!.build.version || graph.build.sha !== this.manifest!.build.sha || graph.source !== source || graph.sourceSha256 !== entry.sourceSha256 || Object.keys(graph.modifiers).length || Object.keys(graph.texts).length) throw new Error(`Pickup graph schema/build changed: ${source}`);
      const textures: Texture[] = [];
      try {
        for (const entry of graph.textures) {
          if (!entry.sha256 || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error('Pickup atlas identity is missing');
          const url = URL.createObjectURL(new Blob([await bytes(entry.path, entry.sha256)], { type: 'image/png' }));
          const image = new Image();
          try { image.src = url; await image.decode(); } finally { URL.revokeObjectURL(url); }
          if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error('Pickup atlas dimensions changed');
          const texture = new Texture(image); texture.generateMipmaps = false; texture.minFilter = texture.magFilter = LinearFilter; texture.needsUpdate = true; textures.push(texture);
        }
        for (const item of Object.values(this.manifest!.items)) if (item.skin.FileName === source) for (const field of ['ExportName', 'ExportNameEnemy', 'ShadowExportName', 'GroundGlowExportName']) if (item.skin[field] && graph.exports[item.skin[field]] === undefined) throw new Error(`Pickup source export is missing: ${item.skin[field]}`);
        if (this.disposed) throw new Error('Pickup graph acquisition ended after disposal');
        const library = new CombatGraphLibrary(graph, textures);
        this.graphs.set(source, library);
      } catch (error) { textures.forEach(texture => texture.dispose()); throw error; }
    })().finally(() => this.pending.delete(key)));
    await this.pending.get(key);
  }

  private async model(source: string) {
    if (this.models.has(source)) return;
    const key = 'model:' + source;
    if (!this.pending.has(key)) this.pending.set(key, (async () => {
      const entry = this.manifest!.models[source];
      const gltf = await new GLTFLoader().parseAsync(await bytes(entry.model, entry.modelSha256), entry.model.slice(0, entry.model.lastIndexOf('/') + 1));
      try {
        await this.materials.ensure(source);
        if (!this.materials.apply(source, gltf.scene, entry.modelSha256, 'source')) throw new Error(`Pickup material recipes are missing: ${source}`);
        const original = gltf.animations.find(clip => clip.name === entry.animation.clip);
        if (!original) throw new Error(`Pickup embedded animation is missing: ${source}`);
        const binding: NativeAnimationBinding = { reference: source, file: source, field: 'embedded', clip: original.name, frameCount: entry.animation.frameCount, frameRate: entry.animation.frameRate,
          poseOnly: false, sourceStart: 0, sourceEnd: entry.animation.frameCount - 1, start: 0, end: entry.animation.frameCount - 1, speed: 1, looping: true, fadeSeconds: 0 };
        gltf.animations = [nativeAnimationClip(original, 'pickup', binding)];
        if (this.disposed) throw new Error('Pickup model acquisition ended after disposal');
        this.models.set(source, gltf);
      } catch (error) { releaseModel(gltf); if (this.disposed) this.materials.dispose(); throw error; }
    })().finally(() => this.pending.delete(key)));
    await this.pending.get(key);
  }

  async ensure(mode: MatchMode, data: GameData, theme: string) {
    const kind = mode === 'GemGrab' ? 'gem' : mode === 'Showdown' ? 'power' : null;
    if (!kind) return;
    await this.load(data);
    const item = this.manifest!.items[kind], models = Object.values(item.models);
    const override = kind === 'power' && this.manifest!.themeOverrides[theme];
    if (override) models.push(override);
    await Promise.all([this.graph(item.skin.FileName), ...[...new Set(models)].map(source => this.model(source))]);
    if (this.disposed) throw new Error('Pickup preparation ended after disposal');
    this.prepared.add(kind);
  }

  create(pickup: Pickup, theme: string) {
    if (!this.prepared.has(pickup.kind) || !this.manifest) throw new Error(`Pickup snapshot was not prepared: ${pickup.kind}`);
    if (this.instances.has(pickup.id)) throw new Error(`Duplicate pickup instance: ${pickup.id}`);
    const item = this.manifest.items[pickup.kind], root = new Group(); root.name = `source-pickup:${item.logic.Name}`;
    const instance: Instance = { root, kind: pickup.kind, displays: [] };
    const library = this.graphs.get(item.skin.FileName)!;
    for (const [field, ground, order] of [['ShadowExportName', true, VIEW.shadowOrder], ['GroundGlowExportName', true, VIEW.glowOrder], ['ExportName', false, VIEW.bodyOrder]] as const) if (item.skin[field]) {
      const display = new CombatClip(library, item.skin[field], Number(item.skin.RandomStartFrame || 0));
      root.add(display.root); instance.displays.push({ display, ground, order });
    }
    const source = pickup.kind === 'power' && this.manifest.themeOverrides[theme] || item.models.SCW;
    if (source) {
      const gltf = this.models.get(source)!;
      const model = clone(gltf.scene); model.rotation.x -= Math.PI / 2; model.name = `source-pickup-model:${source}`; root.add(model);
      instance.mixer = new AnimationMixer(model); instance.mixer.clipAction(gltf.animations[0]).play(); instance.duration = gltf.animations[0].duration;
    }
    if (!root.children.length) throw new Error(`Pickup has no resolved source graphic: ${pickup.kind}`);
    this.instances.set(pickup.id, instance);
    return root;
  }

  update(pickup: Pickup, camera: Camera) {
    const instance = this.instances.get(pickup.id);
    if (!instance || instance.kind !== pickup.kind || ![pickup.age, pickup.x, pickup.y].every(Number.isFinite) || pickup.age < 0) throw new Error(`Invalid pickup snapshot: ${pickup.id}`);
    instance.root.position.set(pickup.x, 0, pickup.y);
    for (const { display, ground, order } of instance.displays) {
      const clip = display.library.graph.clips[display.timeline.root];
      const frame = display.timeline.rootFrozen ? display.timeline.rootStart : (display.timeline.rootStart + Math.floor(pickup.age * clip.fps)) % clip.frames.length;
      display.update(pickup.age, frame, camera, VIEW.pixels, 0, 1, { order });
      if (ground) { display.root.rotation.set(-Math.PI / 2, 0, 0); display.root.position.y = VIEW.floor; }
    }
    if (instance.mixer && instance.duration) instance.mixer.setTime(pickup.age % instance.duration);
  }

  release(id: number) { const instance = this.instances.get(id); if (!instance) return; instance.mixer?.stopAllAction(); instance.displays.forEach(({ display }) => display.dispose()); instance.root.removeFromParent(); this.instances.delete(id); }
  clear() { for (const id of this.instances.keys()) this.release(id); }
  dispose() {
    this.clear();
    for (const graph of this.graphs.values()) { graph.geometries.forEach(geometry => geometry.dispose()); graph.textures.forEach(texture => texture.dispose()); }
    for (const model of this.models.values()) releaseModel(model);
    this.materials.dispose(); this.graphs.clear(); this.models.clear(); this.prepared.clear(); this.disposed = true;
  }
  get diagnostics() { return { instances: this.instances.size, models: this.models.size, graphs: this.graphs.size, prepared: [...this.prepared], parts: [...this.instances.values()].reduce((n, i) => n + i.displays.reduce((m, d) => m + d.display.lastParts.length, 0), 0) }; }
}
