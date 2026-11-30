import { Color, LinearFilter, NoColorSpace, OrthographicCamera, Scene, Texture, TextureLoader, Vector4, WebGLRenderer, WebGLRenderTarget } from 'three';
import { CombatClip, CombatGraphLibrary, CombatTimeline, type ClipPart, type CombatGraph } from '../combat/combat-clip';

export const SC_TEXTURE_BUILD = { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', maximumDimension: 2048 } as const;
export interface SceneTextureEntry { source: string; sourceSha256: string; width: number; height: number; export: string; graphKey?: string }
export interface SceneTextureGraph { path: string; sha256: string; sourceSha256: string }
export interface SceneTextureManifest { build: { version: string; sha: string }; animatedTextures?: Record<string, SceneTextureEntry>; graphs?: Record<string, SceneTextureGraph> }

export function sceneTextureFrame(time: number, count: number, fps: number) {
  if (!Number.isFinite(time) || time < 0 || !Number.isInteger(count) || count < 1 || !Number.isFinite(fps) || fps < 0 || count > 1 && fps === 0) throw new Error('Invalid source scene texture clock');
  if (count === 1) return 0;
  const step = Math.fround(1 / fps), duration = Math.fround(step * count);
  return Math.min(count - 1, Math.max(0, Math.trunc(Math.fround(Math.fround(time % duration) / step))));
}

export function sceneTexturePlacement(width: number, height: number, sourceWidth: number, sourceHeight: number) {
  if (![width, height, sourceWidth, sourceHeight].every(Number.isFinite) || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > SC_TEXTURE_BUILD.maximumDimension || height > SC_TEXTURE_BUILD.maximumDimension || sourceWidth < 0 || sourceHeight < 0) throw new Error('Invalid source scene texture projection');
  return { x: width / 2, y: height / 2, scaleX: sourceWidth > 0 ? width / sourceWidth : 1, scaleY: sourceHeight > 0 ? -height / sourceHeight : -1 };
}

async function verifiedBytes(path: string, expected: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Scene texture asset ${path}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== expected) throw new Error(`Scene texture identity changed: ${path}`);
  return bytes;
}

class SceneTexture {
  readonly target: WebGLRenderTarget;
  private readonly camera: OrthographicCamera;
  private readonly scene = new Scene();
  private readonly clip: CombatClip;
  private readonly placement: ReturnType<typeof sceneTexturePlacement>;
  private readonly maskPool: { target: WebGLRenderTarget; clip: CombatClip; scene: Scene }[] = [];
  private readonly masks = new Map<ClipPart[], Texture>();
  private maskCursor = 0;
  private renderer: WebGLRenderer | null = null;
  private time = 0;
  private key: string | null = null;
  private renders = 0;

  constructor(readonly id: string, readonly entry: SceneTextureEntry, private readonly graph: CombatGraphLibrary) {
    sceneTexturePlacement(entry.width, entry.height, 0, 0);
    this.target = this.createTarget(); this.target.texture.name = id;
    this.camera = new OrthographicCamera(0, entry.width, entry.height, 0, .1, 10);
    this.camera.position.z = 1; this.camera.updateMatrixWorld(true);
    const initial = new CombatTimeline(graph.graph, graph.graph.exports[entry.export], 0, Math.random, true).sample(0, 0);
    const points = initial.flatMap(part => graph.graph.shapes[part.shape].flatMap(command => command.vertices.map(([x, y]) => [part.matrix[0] * x + part.matrix[2] * y + part.matrix[4], part.matrix[1] * x + part.matrix[3] * y + part.matrix[5]])));
    const width = points.length ? Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0])) : 0;
    const height = points.length ? Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1])) : 0;
    this.placement = sceneTexturePlacement(entry.width, entry.height, width, height);
    this.clip = this.createClip(); this.scene.add(this.clip.root);
  }

  private createTarget() { return new WebGLRenderTarget(this.entry.width, this.entry.height, { depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false }); }
  private createClip() { return new CombatClip(this.graph, this.entry.export, 0, { width: this.entry.width, height: this.entry.height, resolve: parts => this.mask(parts) }); }
  private position(clip: CombatClip) { clip.root.position.set(this.placement.x, this.placement.y, 0); clip.root.scale.set(this.placement.scaleX, this.placement.scaleY, 1); }
  private mask(parts: ClipPart[]): Texture {
    const existing = this.masks.get(parts); if (existing) return existing;
    const index = this.maskCursor++;
    let item = this.maskPool[index];
    if (!item) { const clip = this.createClip(), scene = new Scene(); scene.add(clip.root); item = { target: this.createTarget(), clip, scene }; this.maskPool.push(item); }
    this.masks.set(parts, item.target.texture);
    item.clip.setParts(parts, this.camera, 1, 0, 1); this.position(item.clip);
    this.draw(item.target, item.scene);
    return item.target.texture;
  }
  private draw(target: WebGLRenderTarget, scene: Scene) {
    this.renderer!.setRenderTarget(target); this.renderer!.setScissorTest(false);
    this.renderer!.setClearColor(0, 0); this.renderer!.clear(); this.renderer!.render(scene, this.camera);
  }
  reset() { this.time = 0; this.key = null; }
  render(renderer: WebGLRenderer, dt: number) {
    if (!Number.isFinite(dt) || dt < 0) throw new Error('Invalid scene texture delta');
    this.time = Math.fround(this.time + dt);
    const root = this.graph.graph.clips[this.graph.graph.exports[this.entry.export]];
    if (!root) throw new Error(`Source scene texture root is not a movie clip: ${this.id}`);
    const parts = this.clip.timeline.sample(this.time, sceneTextureFrame(this.time, root.frames.length, root.fps));
    const key = JSON.stringify(parts); if (key === this.key) return;
    const previous = renderer.getRenderTarget(), viewport = renderer.getViewport(new Vector4()), scissor = renderer.getScissor(new Vector4()), scissorTest = renderer.getScissorTest();
    const color = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    try {
      this.renderer = renderer; this.maskCursor = 0; this.masks.clear(); renderer.autoClear = false;
      this.clip.setParts(parts, this.camera, 1, 0, 1); this.position(this.clip);
      this.draw(this.target, this.scene); this.key = key; this.renders++;
    } finally {
      this.renderer = null; renderer.setRenderTarget(previous); renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest); renderer.setClearColor(color, alpha); renderer.autoClear = autoClear;
    }
  }
  get diagnostics() { return { id: this.id, time: this.time, renders: this.renders, width: this.entry.width, height: this.entry.height, maskTargets: this.maskPool.length, placement: this.placement }; }
  dispose() { this.clip.dispose(); this.scene.clear(); this.target.dispose(); for (const item of this.maskPool) { item.clip.dispose(); item.scene.clear(); item.target.dispose(); } this.maskPool.length = 0; this.masks.clear(); }
}

export class SceneTextureLibrary {
  private generation = 0;
  private manifest: SceneTextureManifest | null = null;
  private readonly graphs = new Map<string, Promise<CombatGraphLibrary>>();
  private readonly atlases = new Map<string, Promise<Texture>>();
  private readonly targets = new Map<string, Promise<SceneTexture>>();
  private readonly ready = new Map<string, SceneTexture>();
  private readonly active = new Set<string>();
  load(manifest: SceneTextureManifest) {
    if (manifest.build.version !== SC_TEXTURE_BUILD.version || manifest.build.sha !== SC_TEXTURE_BUILD.sha) throw new Error('Scene texture build mismatch');
    this.manifest = manifest;
  }
  has(id: string) { return !!this.manifest?.animatedTextures?.[id]; }
  private async graph(source: string, graphKey = source) {
    let task = this.graphs.get(graphKey);
    if (!task) {
      task = (async () => {
        const generation = this.generation;
        const entry = this.manifest?.graphs?.[graphKey]; if (!entry) throw new Error(`Scene texture graph missing: ${graphKey}`);
        const graph: CombatGraph = JSON.parse(new TextDecoder().decode(await verifiedBytes(entry.path, entry.sha256)));
        if (generation !== this.generation) throw new Error('Scene texture acquisition was cancelled');
        if (graph.source !== source || graph.sourceSha256 !== entry.sourceSha256 || graph.build?.version !== SC_TEXTURE_BUILD.version || graph.build.sha !== SC_TEXTURE_BUILD.sha) throw new Error(`Scene texture graph source mismatch: ${source}`);
        const results = await Promise.allSettled(graph.textures.map(async item => {
          let pending = this.atlases.get(item.path);
          if (!pending) {
            pending = (async () => {
              const hash = (item as typeof item & { sha256: string }).sha256;
              if (!hash) throw new Error(`Scene texture atlas identity missing: ${item.path}`);
              const bytes = await verifiedBytes(item.path, hash), url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
              try { const texture = await new TextureLoader().loadAsync(url); texture.generateMipmaps = false; texture.minFilter = texture.magFilter = LinearFilter; texture.colorSpace = NoColorSpace; return texture; }
              finally { URL.revokeObjectURL(url); }
            })().catch(error => { if (this.atlases.get(item.path) === pending) this.atlases.delete(item.path); throw error; });
            this.atlases.set(item.path, pending);
          }
          return pending;
        }));
        const failure = results.find(result => result.status === 'rejected'); if (failure?.status === 'rejected') throw failure.reason;
        if (generation !== this.generation) throw new Error('Scene texture acquisition was cancelled');
        return new CombatGraphLibrary(graph, results.map(result => (result as PromiseFulfilledResult<Texture>).value), true);
      })().catch(error => { if (this.graphs.get(graphKey) === task) this.graphs.delete(graphKey); throw error; });
      this.graphs.set(graphKey, task);
    }
    return task;
  }
  async ensure(id: string): Promise<Texture> {
    let task = this.targets.get(id);
    if (!task) {
      task = (async () => {
        const generation = this.generation;
        const entry = this.manifest?.animatedTextures?.[id]; if (!entry) throw new Error(`Scene texture reference missing: ${id}`);
        const graph = await this.graph(entry.source, entry.graphKey);
        if (generation !== this.generation) throw new Error('Scene texture acquisition was cancelled');
        if (graph.graph.sourceSha256 !== entry.sourceSha256 || graph.graph.exports[entry.export] === undefined) throw new Error(`Scene texture export/source changed: ${id}`);
        const texture = new SceneTexture(id, entry, graph); this.ready.set(id, texture); return texture;
      })().catch(error => { if (this.targets.get(id) === task) this.targets.delete(id); throw error; });
      this.targets.set(id, task);
    }
    return (await task).target.texture;
  }
  activate(ids: string[]) { this.active.clear(); for (const id of ids) if (this.has(id)) { if (!this.ready.has(id)) throw new Error(`Scene texture is not prepared: ${id}`); this.ready.get(id)!.reset(); this.active.add(id); } }
  render(renderer: WebGLRenderer, dt: number) { for (const id of this.active) this.ready.get(id)!.render(renderer, dt); }
  get diagnostics() { return { active: this.active.size, prepared: this.ready.size, targets: [...this.ready.values()].map(target => target.diagnostics) }; }
  dispose() { this.generation++; this.active.clear(); for (const target of this.ready.values()) target.dispose(); for (const graph of this.graphs.values()) void graph.then(value => { for (const geometry of value.geometries.values()) geometry.dispose(); }, () => {}); for (const atlas of this.atlases.values()) void atlas.then(value => value.dispose(), () => {}); this.targets.clear(); this.ready.clear(); this.graphs.clear(); this.atlases.clear(); }
}
