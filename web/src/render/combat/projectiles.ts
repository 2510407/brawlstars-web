import { Group, LinearFilter, Texture, TextureLoader, Vector3, type Camera } from 'three';
import { projectedSpriteRotation } from '../core/screen-heading';
import type { Bullet, GameData, Row } from '../../game/core/types';
import type { Match } from '../../game/core/match';
import { ModelLibrary } from '../actors/models';
import { cannonProjectileHeightTiles } from '../../game/combat/projectile-flight';
import { projectileClipTransform, projectileFrameByElevation, projectileShadowScale, projectileVisualScale } from './projectile-visual';
import { combatDependencies, sourceFlag } from '../../game/combat/combat-source';
import { CombatClip, CombatGraphLibrary, type CombatGraph } from './combat-clip';
import { mergeCannonRecords, type PennyCombatSources } from './penny-combat-sources';

const VIEW = { spriteUnitsPerPixel: 1 / 50, modelUnits: 1, alphaTest: 0.01, modelPrefix: 'projectile:', epsilon: 1e-6 } as const;
const PATH = '/assets/projectiles/manifest.json';
interface Graphic { source: Row; blue: string; red: string; blueModel: string; redModel: string }
interface Manifest { build: GameData['build']; projectiles: Record<string, Graphic>; graphs: Record<string, { path: string; sourceSha256: string }>; models: Record<string, { path: string }> }
interface Instance { root: Group; display?: CombatClip; warning?: CombatClip; shadow?: CombatClip; graphic: Graphic; frame: number; model?: Group; previousPosition?: Vector3; elevationFrame?: number }

export class ProjectileGraphics {
  private manifest: Manifest | null = null;
  private cannon: PennyCombatSources | null = null;
  private loading: Promise<void> | null = null;
  private readonly textures = new Map<string, Texture>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly graphs = new Map<string, CombatGraphLibrary>();
  private readonly instances = new Map<number, Instance>();
  readonly unresolved = new Set<string>();
  private readonly point = new Vector3();
  private readonly direction = new Vector3();

  constructor(private readonly library: ModelLibrary) {}

  private async ensureGraph(source: string) {
    if (this.graphs.has(source)) return;
    let pending = this.pending.get(source);
    if (!pending) {
      pending = (async () => {
        const entry = this.manifest!.graphs[source];
        const path = entry?.path;
        if (!path) throw new Error(`Projectile display graph is missing: ${source}`);
        const response = await fetch(path);
        if (!response.ok) throw new Error(`Projectile display graph: HTTP ${response.status}`);
        const graph: CombatGraph = await response.json();
        if (graph.source !== source || graph.sourceSha256 !== entry.sourceSha256 || graph.build?.version !== this.manifest!.build.version || graph.build.sha !== this.manifest!.build.sha) throw new Error(`Projectile graph build/source mismatch: ${source}`);
        const textures = await Promise.all(graph.textures.map(async entry => {
          const existing = this.textures.get(entry.path);
          if (existing) return existing;
          const texture = await new TextureLoader().loadAsync(entry.path);
          texture.generateMipmaps = false; texture.minFilter = LinearFilter;
          this.textures.set(entry.path, texture);
          return texture;
        }));
        this.graphs.set(source, new CombatGraphLibrary(graph, textures));
      })().finally(() => this.pending.delete(source));
      this.pending.set(source, pending);
    }
    await pending;
  }

  private async load(data: GameData) {
    if (this.manifest) return;
    if (!this.loading) this.loading = (async () => {
      const response = await fetch(PATH);
      if (!response.ok) throw new Error(`Projectile graphics manifest: HTTP ${response.status}`);
      const manifest: Manifest = await response.json();
      if (manifest.build.version !== data.build.version || manifest.build.sha !== data.build.sha) throw new Error('Projectile graphics build mismatch');
      this.library.registerPaths(Object.fromEntries(Object.entries(manifest.models).map(([id, model]) => [VIEW.modelPrefix + id, model.path])));
      this.manifest = manifest;
    })().finally(() => { this.loading = null; });
    await this.loading;
  }

  async ensure(match: Match, data: GameData) {
    await this.load(data);
    const names = combatDependencies(match.fighters, data).projectiles;
    const sources = new Set<string>(), models = new Set<string>();
    for (const name of names) {
      const graphic = this.manifest!.projectiles[name];
      if (!graphic) { this.unresolved.add(`${name}: missing source skin`); continue; }
      for (const color of ['blue', 'red'] as const) {
        if (graphic[color]) sources.add(graphic.source.FileName);
        const model = graphic[color === 'blue' ? 'blueModel' : 'redModel'];
        if (model) {
          if (!this.manifest!.models[model]) throw new Error(`Projectile model is missing: ${model}`);
          models.add(VIEW.modelPrefix + model);
        }
      }
    }
    await Promise.all([this.library.ensure([...models]), ...[...sources].map(source => this.ensureGraph(source))]);
  }

  async registerCannon(base: GameData, sources: PennyCombatSources) {
    await this.load(base);
    const extra = sources.data;
    if (extra.build.version !== base.build.version || extra.build.sha !== base.build.sha) throw new Error('Cannon projectile source build mismatch');
    const projectiles = mergeCannonRecords(this.manifest!.projectiles, { [extra.projectileGraphic.source.Name]: extra.projectileGraphic });
    this.manifest = { ...this.manifest!, projectiles }; this.cannon = sources;
  }

  create(bullet: Bullet, friendly: boolean): Group | null {
    const graphic = this.manifest?.projectiles[bullet.source.Name];
    if (!graphic) { this.unresolved.add(`${bullet.source.Name}: graphic not loaded`); return null; }
    const color = friendly ? 'blue' : 'red';
    const shadowName = bullet.source.Name === this.cannon?.data.projectileGraphic.source.Name ? graphic.source.ShadowExportName : '';
    const shadowGraph = shadowName ? this.cannon?.graph(graphic.source.FileName, shadowName) : undefined;
    if (shadowName && !shadowGraph) throw new Error('Cannon projectile shadow graph is missing');
    const root = new Group();
    root.name = `source-projectile:${bullet.source.Name}`;
    const instance: Instance = { root, graphic, frame: -1 };
    if (graphic[color]) {
      const base = this.graphs.get(graphic.source.FileName);
      const graph = base?.graph.exports[graphic[color]] !== undefined ? base : this.cannon?.graph(graphic.source.FileName, graphic[color]);
      if (!graph) { this.unresolved.add(`${bullet.source.Name}: display graph not prepared`); return null; }
      instance.display = new CombatClip(graph, graphic[color], Number(graphic.source.RandomStartFrame || 0));
      root.add(instance.display.root);
    }
    if (Number(bullet.source.PreExplosionTimeMs || 0) > 0 && this.cannon) {
      const name = graphic.source[friendly ? 'PreExplosionBlueExportName' : 'PreExplosionRedExportName'];
      const source = graphic.source.PreExplosionExportFileName || graphic.source.FileName;
      const graph = name && this.cannon.graph(source, name);
      if (graph) { instance.warning = new CombatClip(graph, name); root.add(instance.warning.root); }
    }
    if (shadowGraph) {
      instance.shadow = new CombatClip(shadowGraph, shadowName); root.add(instance.shadow.root);
    }
    const model = graphic[friendly ? 'blueModel' : 'redModel'];
    if (model && this.library.models.has(VIEW.modelPrefix + model)) {
      instance.model = this.library.prop(VIEW.modelPrefix + model, undefined, false);
      root.add(instance.model);
    }
    if (!root.children.length) this.unresolved.add(`${bullet.source.Name}: source skin has no standalone graphic; attack effects remain unresolved`);
    this.instances.set(bullet.id, instance);
    return root;
  }

  update(bullet: Bullet, camera: Camera) {
    const instance = this.instances.get(bullet.id);
    if (!instance) return;
    const source = instance.graphic.source;
    const scale = projectileVisualScale(bullet.source, source, bullet.traveled / bullet.maxDistance);
    const rendering = source.Rendering;
    const sourceHeight = cannonProjectileHeightTiles(bullet);
    if (sourceHeight !== null) instance.root.position.y = sourceHeight;
    instance.root.visible = bullet.age >= Number(source.HideTime || 0) / 1000;
    if (instance.model) {
      instance.model.scale.setScalar(VIEW.modelUnits * scale);
      instance.model.rotation.y = Math.atan2(bullet.vx, bullet.vy);
    }
    if (instance.shadow) {
      const shadow = instance.shadow, clip = shadow.library.graph.clips[shadow.timeline.root];
      const frame = Math.floor(bullet.age * clip.fps) % clip.frames.length;
      shadow.update(bullet.age, frame, camera, VIEW.spriteUnitsPerPixel * projectileShadowScale(Math.max(0, instance.root.position.y)), 0, 1, { order: -20 });
      shadow.root.rotation.set(-Math.PI / 2, 0, 0);
      shadow.root.position.set(0, .025 - instance.root.position.y, 0);
    }
    if (instance.warning) {
      const warning = instance.warning, clip = warning.library.graph.clips[warning.timeline.root];
      warning.root.visible = Math.max(0, bullet.flightDuration - bullet.age) <= Math.trunc(Number(bullet.source.PreExplosionTimeMs) / 50) * .05;
      if (warning.root.visible) {
        const sourceScale = Number(source.PreExplosionScale || 0);
        warning.update(bullet.age, Math.floor(bullet.age * clip.fps) % clip.frames.length, camera, VIEW.spriteUnitsPerPixel * (sourceScale > 0 ? sourceScale * .01 : 1), 0, 1);
        warning.root.rotation.set(-Math.PI / 2, 0, 0);
        warning.root.position.set(bullet.aim.x - bullet.x, .045 - instance.root.position.y, bullet.aim.y - bullet.y);
      }
    }
    const display = instance.display;
    if (!display) return;
    const clip = display.library.graph.clips[display.timeline.root];
    const count = clip?.frames.length ?? 1;
    this.point.copy(instance.root.position).project(camera);
    // Sample a short local tangent, not a full second of travel. A long
    // perspective projection can cross the camera plane and flip the sprite.
    const tangent = 0.1 / Math.max(VIEW.epsilon, Math.hypot(bullet.vx, bullet.vy));
    this.direction.set(instance.root.position.x + bullet.vx * tangent, instance.root.position.y, instance.root.position.z + bullet.vy * tangent).project(camera).sub(this.point);
    // Projection returns normalized device coordinates, not square pixels.
    // Correct the X/Y ratio before using the vector as a billboard heading.
    const projection = camera.projectionMatrix.elements;
    const angle = projectedSpriteRotation(this.direction.x, this.direction.y, Math.abs(projection[5] / projection[0]));
    const transform = projectileClipTransform(rendering, angle * 180 / Math.PI, count);
    if (rendering === 'UseZFrames' && instance.previousPosition) {
      const dx = instance.root.position.x - instance.previousPosition.x, dy = instance.root.position.y - instance.previousPosition.y, dz = instance.root.position.z - instance.previousPosition.z;
      if (dx * dx + dy * dy + dz * dz > VIEW.epsilon) instance.elevationFrame = projectileFrameByElevation(Math.hypot(dx, dz), dy, count);
    }
    (instance.previousPosition ??= new Vector3()).copy(instance.root.position);
    const start = display.timeline.rootStart;
    const distanceFrame = sourceFlag(source.AnimateByDistanceTravelled) ? (Math.max(0, Math.min(count - 1, Math.floor(bullet.traveled / bullet.maxDistance * count))) + start) % count : null;
    const timeFrame = display.timeline.rootFrozen ? start : (start + Math.floor(bullet.age * (clip?.fps ?? 0))) % count;
    const index = display.timeline.grouped || sourceFlag(source.SpecialVisualState) ? 0 : distanceFrame ?? (rendering === 'UseZFrames' ? instance.elevationFrame ?? start : transform.directionalFrame ?? timeFrame);
    display.update(bullet.age, index, camera, VIEW.spriteUnitsPerPixel * scale, transform.rotation, transform.verticalSign);
    instance.frame = index;
  }

  release(id: number) {
    const instance = this.instances.get(id);
    if (!instance) return;
    instance.display?.dispose();
    instance.warning?.dispose();
    instance.shadow?.dispose();
    this.instances.delete(id);
  }

  clear() { for (const id of this.instances.keys()) this.release(id); }
  get diagnostics() { return { sourceInstances: this.instances.size, loadedAtlases: this.textures.size, loadedGraphs: this.graphs.size, graphParts: [...this.instances.values()].reduce((total, instance) => total + (instance.display?.lastParts.length ?? 0) + (instance.shadow?.lastParts.length ?? 0), 0), unresolved: [...this.unresolved] }; }
}
