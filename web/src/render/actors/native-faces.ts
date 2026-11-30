import { Color, LinearFilter, Material, Mesh, MeshToonMaterial, Object3D, OrthographicCamera, Scene, Texture, TextureLoader, Vector4, WebGLRenderer, WebGLRenderTarget, type AnimationAction } from 'three';
import { CombatClip, CombatGraphLibrary, type CombatGraph, type ClipPart } from '../combat/combat-clip';
import { sameClipParts } from './face-parts-comparison';
import { NativeActorMaterial } from '../materials/native-materials';

export const NATIVE_FACE_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  sourceSha256: '9666b18b5b02a2437e95986f6b7257364e4e8f6780d32649891fb7914f099dbe',
  standardUV: [2, 2, 0, -1], wholeTextureUV: [1, -1, 0, 1],
  standardExtent: 512, scaledExtent: 1024,
  registrationOrder: ['idle', 'win', 'winLoop', 'lose', 'loseLoop', 'lobby', 'lobbyLoop', 'hero', 'heroLoop', 'heroIdle', 'signature', 'profile', 'intro', 'walk'],
} as const;
const POLICY = { manifest: '/assets/faces/native-manifest.json', maxReplayTicks: 12000, epsilon: 1e-7 } as const;

export interface FaceBinding { reference: string; export: string; freezeFrame: number; faceField: string }
export interface FaceActorData {
  extent: number; uvTransform: [number, number, number, number]; wholeTexture: boolean; scaledUpTexture: boolean;
  bindings: Record<string, FaceBinding>; graph: { path: string; sha256: string; sourceSha256: string };
}
interface FaceManifest { build: { version: string; sha: string }; actors: Record<string, FaceActorData> }
export interface FaceAnimationState { current: string; time: number; actions: Map<string, AnimationAction> }

export function selectFaceAction(candidates: { name: string; weight: number }[], bindings: Record<string, FaceBinding>) {
  const order: readonly string[] = NATIVE_FACE_BUILD.registrationOrder;
  let selected = '', weight = 0, rank = Infinity;
  for (const candidate of candidates) {
    if (!bindings[candidate.name]) continue;
    const index = order.indexOf(candidate.name.split(':')[0]), priority = index < 0 ? order.length : index;
    if (candidate.weight > weight || candidate.weight > 0 && candidate.weight === weight && priority < rank) {
      selected = candidate.name; weight = candidate.weight; rank = priority;
    }
  }
  return selected || (bindings.idle ? 'idle' : '');
}

export function hasNativeStencil(material: Material) {
  const shader = material.userData.SC_shader;
  return !!shader?.constants?.includes('STENCIL') || Object.hasOwn(shader?.variables?.floatVectors ?? {}, 'stencilScaleOffset');
}

export function prepareFaceGraph(graph: CombatGraph): CombatGraph {
  if (Object.values(graph.modifiers).some(value => ![38, 39, 40].includes(value))) throw new Error('Native facial mask modifier is unresolved');
  const clips = { ...graph.clips };
  for (const [id, field] of Object.entries(graph.texts)) {
    if (!field || typeof field !== 'object' || (field as { text?: unknown }).text !== '') throw new Error(`Native facial text is unresolved: ${id}`);
    clips[Number(id)] = { children: [], names: [], blending: [], frames: [[]], fps: 1, labels: {} };
  }
  return { ...graph, clips, texts: {} };
}

export function faceFrame(count: number, fps: number, time: number, freezeFrame: number) {
  if (!Number.isInteger(count) || count < 1 || !Number.isFinite(fps) || fps <= 0 || !Number.isFinite(time) || time < 0 || !Number.isInteger(freezeFrame) || freezeFrame < -1) throw new Error('Invalid native facial clock');
  if (freezeFrame >= 0) return freezeFrame < count ? freezeFrame : 0;
  return Math.floor(time * fps + POLICY.epsilon) % count;
}

const FACE_FRAGMENT = `
uniform sampler2D nativeFaceMap;
varying vec2 vNativeFaceUv;
vec3 nativeFaceLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
`;
const FACE_COMPOSE = `
vec4 nativeFacePixel = texture2D(nativeFaceMap, vNativeFaceUv);
float nativeFaceInside = step(vNativeFaceUv.x, 1.0) * step(vNativeFaceUv.y, 1.0);
float nativeFaceAlpha = nativeFacePixel.a * nativeFaceInside;
vec3 nativeFaceColor = nativeFaceLinear(clamp(nativeFacePixel.rgb / max(nativeFacePixel.a, 0.000001), 0.0, 1.0));
outgoingLight = outgoingLight * (1.0 - nativeFaceAlpha) + nativeFaceColor * nativeFaceAlpha;
`;

function attachStencil(material: MeshToonMaterial, target: Texture, uv: Vector4) {
  material.onBeforeCompile = shader => {
    shader.uniforms.nativeFaceMap = { value: target };
    shader.uniforms.nativeFaceUV = { value: uv };
    shader.vertexShader = `uniform vec4 nativeFaceUV; varying vec2 vNativeFaceUv;\n${shader.vertexShader}`
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvNativeFaceUv = uv * nativeFaceUV.xy + nativeFaceUV.zw;\nvNativeFaceUv.y = 1.0 - vNativeFaceUv.y;');
    shader.fragmentShader = FACE_FRAGMENT + shader.fragmentShader.replace('#include <opaque_fragment>', FACE_COMPOSE + '\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'native-face-stencil-v1';
  material.userData.nativeFaceStencil = true;
  material.needsUpdate = true;
}

export class NativeFaceInstance {
  readonly target: WebGLRenderTarget;
  private readonly scene = new Scene();
  private readonly camera: OrthographicCamera;
  private readonly materials = new Set<Material>();
  private readonly nativeMaterials = new Set<NativeActorMaterial>();
  private readonly logicalStates = new Map<AnimationAction, string>();
  private readonly tickRate: number;
  private clip: CombatClip | null = null;
  private binding: FaceBinding | null = null;
  private alias = '';
  private origin = 0;
  private tick = -1;
  private previousParts: readonly ClipPart[] | null = null;
  private dirty = true;
  private disposed = false;
  private renders = 0;
  private meshCount = 0;
  private frame = 0;
  private maskRenderer: WebGLRenderer | null = null;
  private maskCursor = 0;
  private readonly masks = new Map<ClipPart[], Texture>();
  private readonly maskPool: { target: WebGLRenderTarget; clip: CombatClip; scene: Scene }[] = [];

  private createClip(name: string): CombatClip {
    return new CombatClip(this.library, name, 0, this.library.allowMasks ? {
      width: this.data.extent, height: this.data.extent, resolve: parts => this.resolveMask(parts),
    } : undefined);
  }

  private resolveMask(parts: ClipPart[]): Texture {
    const cached = this.masks.get(parts); if (cached) return cached;
    if (!this.maskRenderer || !this.binding) throw new Error('Facial mask sampled outside render');
    const index = this.maskCursor++;
    let item = this.maskPool[index];
    if (!item) {
      const target = new WebGLRenderTarget(this.data.extent, this.data.extent, {
        depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false,
      });
      const clip = this.createClip(this.binding.export), scene = new Scene(); scene.add(clip.root);
      item = { target, clip, scene }; this.maskPool.push(item);
    }
    this.masks.set(parts, item.target.texture);
    item.clip.setParts(parts, this.camera, 1, 0, 1);
    this.maskRenderer.setRenderTarget(item.target); this.maskRenderer.setScissorTest(false);
    this.maskRenderer.setClearColor(0, 0); this.maskRenderer.clear(); this.maskRenderer.render(item.scene, this.camera);
    return item.target.texture;
  }

  constructor(readonly id: string, readonly data: FaceActorData, private readonly library: CombatGraphLibrary,
    private readonly animation: () => FaceAnimationState, private readonly release: () => void) {
    const size = data.extent;
    if (![NATIVE_FACE_BUILD.standardExtent, NATIVE_FACE_BUILD.scaledExtent].includes(size as 512 | 1024)) throw new Error(`Unresolved native facial extent: ${id}`);
    const expected = data.wholeTexture ? NATIVE_FACE_BUILD.wholeTextureUV : NATIVE_FACE_BUILD.standardUV;
    if (!data.uvTransform.every((value, i) => value === expected[i])) throw new Error(`Native facial UV mismatch: ${id}`);
    this.target = new WebGLRenderTarget(size, size, { depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
    this.target.texture.name = `native-face:${id}`;
    this.camera = new OrthographicCamera(0, size, size, 0, 0.1, 10);
    this.camera.position.z = 1; this.camera.updateMatrixWorld(true);
    this.tickRate = Math.max(...Object.values(library.graph.clips).map(clip => clip.fps));
    if (!Number.isFinite(this.tickRate) || this.tickRate <= 0) throw new Error(`Invalid native facial frame rate: ${id}`);
    const initial = animation();
    const action = initial.actions.get(initial.current);
    if (action) this.logicalStates.set(action, initial.current);
  }

  attach(object: Object3D) {
    const replacements = new Map<Material, Material>(), uv = new Vector4(...this.data.uvTransform);
    object.traverse(node => {
      if (!(node instanceof Mesh)) return;
      let attached = false;
      const replace = (source: Material) => {
        if (!hasNativeStencil(source)) return source;
        if (source instanceof NativeActorMaterial) {
          if (!node.geometry.hasAttribute('uv')) throw new Error(`Native facial UV is unresolved: ${this.id}/${node.name}`);
          attached = true; source.setFace(this.target.texture, uv); this.nativeMaterials.add(source); return source;
        }
        if (!(source instanceof MeshToonMaterial) || !node.geometry.hasAttribute('uv')) throw new Error(`Native facial material/UV is unresolved: ${this.id}/${node.name}`);
        attached = true;
        let material = replacements.get(source);
        if (!material) {
          material = source.clone();
          attachStencil(material as MeshToonMaterial, this.target.texture, uv);
          replacements.set(source, material); this.materials.add(material);
        }
        return material;
      };
      node.material = Array.isArray(node.material) ? node.material.map(replace) : replace(node.material);
      if (attached) this.meshCount++;
    });
    if (!this.meshCount) throw new Error(`No source stencil-capable material: ${this.id}`);
  }

  private refresh() {
    const state = this.animation(), requested = state.actions.get(state.current);
    if (!Number.isFinite(state.time) || state.time < 0) throw new Error(`Invalid facial animation time: ${this.id}`);
    if (requested) this.logicalStates.set(requested, state.current);
    const alias = selectFaceAction([...this.logicalStates].filter(([action]) => action.enabled && action.isScheduled()).map(([action, name]) => ({ name, weight: action.getEffectiveWeight() })), this.data.bindings);
    if (alias !== this.alias) {
      this.alias = alias; this.origin = state.time; this.tick = -1; this.previousParts = null; this.dirty = true;
      this.clip?.dispose(); this.scene.clear(); this.clip = null;
      this.binding = this.data.bindings[alias] ?? null;
      if (this.binding) { this.clip = this.createClip(this.binding.export); this.scene.add(this.clip.root); }
    }
    if (!this.clip || !this.binding) return;
    const root = this.library.graph.clips[this.library.graph.exports[this.binding.export]];
    if (!root) throw new Error(`Native face root is not a movie clip: ${this.binding.export}`);
    const time = Math.max(0, state.time - this.origin);
    const targetTick = this.binding.freezeFrame >= 0 ? 0 : Math.floor(time * this.tickRate + POLICY.epsilon);
    if (targetTick < this.tick || targetTick - this.tick > POLICY.maxReplayTicks) throw new Error(`Native facial clock cannot replay this time jump: ${this.id}`);
    let updated = false;
    for (let tick = this.tick + 1; tick <= targetTick; tick++) {
      const sample = tick / this.tickRate;
      this.frame = faceFrame(root.frames.length, root.fps, sample, this.binding.freezeFrame);
      this.clip.update(this.binding.freezeFrame >= 0 ? 0 : sample, this.frame, this.camera, 1, 0, 1);
      updated = true;
    }
    this.tick = targetTick;
    if (updated) {
      const parts = this.clip.lastParts;
      if (!this.previousParts || !sameClipParts(this.previousParts, parts)) this.dirty = true;
      this.previousParts = parts;
    }
  }

  render(renderer: WebGLRenderer) {
    if (this.disposed) return;
    const target = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    const color = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha();
    const viewport = renderer.getViewport(new Vector4()), scissor = renderer.getScissor(new Vector4()), scissorTest = renderer.getScissorTest();
    try {
      this.maskRenderer = renderer; this.maskCursor = 0; this.masks.clear(); renderer.autoClear = false;
      this.refresh();
      if (!this.dirty) return;
      renderer.setRenderTarget(this.target); renderer.setScissorTest(false);
      renderer.setClearColor(0, 0); renderer.autoClear = false; renderer.clear();
      if (this.clip) renderer.render(this.scene, this.camera);
      this.dirty = false; this.renders++;
    } finally {
      this.maskRenderer = null;
      renderer.setRenderTarget(target); renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      renderer.setClearColor(color, alpha); renderer.autoClear = autoClear;
    }
  }

  get diagnostics() { return { id: this.id, action: this.alias, reference: this.binding?.reference ?? '', rootFrame: this.frame, tick: this.tick, parts: this.clip?.lastParts.length ?? 0, renders: this.renders, meshes: this.meshCount, extent: this.data.extent, uvTransform: this.data.uvTransform, frozen: (this.binding?.freezeFrame ?? -1) >= 0, disposed: this.disposed }; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.clip?.dispose(); this.scene.clear(); this.previousParts = null;
    this.materials.forEach(material => material.dispose()); this.materials.clear();
    this.nativeMaterials.forEach(material => material.setFace(null)); this.nativeMaterials.clear();
    this.target.dispose(); this.release();
    for (const item of this.maskPool) { item.clip.dispose(); item.scene.clear(); item.target.dispose(); }
    this.maskPool.length = 0; this.masks.clear();
  }
}

export class NativeFaceLibrary {
  private manifest: FaceManifest | null = null;
  private readonly graphs = new Map<string, CombatGraphLibrary>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly textures = new Map<string, Promise<Texture>>();
  private readonly textureUsers = new Map<string, number>();
  private readonly instances = new Set<NativeFaceInstance>();
  private disposed = false;

  private releaseTextures(keys: string[]) {
    for (const key of keys) {
      const users = this.textureUsers.get(key) ?? 0;
      if (users > 1) { this.textureUsers.set(key, users - 1); continue; }
      this.textureUsers.delete(key);
      const texture = this.textures.get(key);
      this.textures.delete(key);
      if (texture) void texture.then(value => value.dispose(), () => {});
    }
  }

  async load(build: { version: string; sha: string }, manifestPath: string = POLICY.manifest, expectedSha256?: string) {
    if (this.disposed) throw new Error('Native facial library is disposed');
    const response = await fetch(manifestPath);
    if (!response.ok) throw new Error(`Native facial manifest: HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (expectedSha256 && [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('') !== expectedSha256) throw new Error('Native facial manifest identity changed');
    const manifest: FaceManifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.build.version !== NATIVE_FACE_BUILD.version || manifest.build.sha !== NATIVE_FACE_BUILD.fingerprint || build.version !== manifest.build.version || build.sha !== manifest.build.sha) throw new Error('Native facial data belongs to a different APK build');
    if (this.disposed) throw new Error('Native facial library is disposed');
    this.manifest = manifest;
  }

  has(id: string) { return !!this.manifest?.actors[id]; }

  validateModel(id: string, object: Object3D) {
    if (!this.has(id)) return;
    let count = 0;
    object.traverse(node => {
      if (!(node instanceof Mesh)) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) if (hasNativeStencil(material)) {
        if (!node.geometry.hasAttribute('uv')) throw new Error(`Native facial UV is unresolved: ${id}/${node.name}`);
        count++;
      }
    });
    if (!count) throw new Error(`No source stencil-capable material: ${id}`);
  }

  async ensure(id: string) {
    if (this.disposed) throw new Error('Native facial library is disposed');
    if (!this.manifest) throw new Error('Native facial manifest is not loaded');
    const actor = this.manifest.actors[id];
    if (!actor || this.graphs.has(id)) return;
    let pending = this.pending.get(id);
    if (!pending) {
      pending = (async () => {
        const response = await fetch(actor.graph.path);
        if (!response.ok) throw new Error(`Native facial graph ${id}: HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
        if (digest !== actor.graph.sha256) throw new Error(`Native facial graph identity changed: ${id}`);
        const graph: CombatGraph = JSON.parse(new TextDecoder().decode(bytes));
        if (graph.build?.version !== NATIVE_FACE_BUILD.version || graph.build.sha !== NATIVE_FACE_BUILD.fingerprint || graph.sourceSha256 !== NATIVE_FACE_BUILD.sourceSha256 || actor.graph.sourceSha256 !== graph.sourceSha256) throw new Error(`Native facial source/build mismatch: ${id}`);
        for (const entry of graph.textures) {
          if (!entry.sha256 || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error(`Native facial atlas identity is missing: ${id}`);
          if (!entry.path.startsWith('/') || entry.path.startsWith('//') || /[\\%?#]/.test(entry.path)
            || entry.path.split('/').some(part => part === '.' || part === '..')) throw new Error(`Native facial atlas URL is invalid: ${id}`);
        }
        if (this.disposed) throw new Error('Native facial library is disposed');
        const keys = graph.textures.map(entry => `${entry.path}:${entry.sha256}`);
        for (const key of keys) this.textureUsers.set(key, (this.textureUsers.get(key) ?? 0) + 1);
        let retained = false;
        try {
          const textureResults = await Promise.allSettled(graph.textures.map(entry => {
            const key = `${entry.path}:${entry.sha256}`;
            let pending = this.textures.get(key);
            if (!pending) {
              pending = (async () => {
                const response = await fetch(entry.path);
                if (!response.ok) throw new Error(`Native facial atlas ${id}: HTTP ${response.status}`);
                const bytes = await response.arrayBuffer();
                const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
                if (hash !== entry.sha256) throw new Error(`Native facial atlas identity changed: ${id}`);
                const url = URL.createObjectURL(new Blob([bytes]));
                try {
                  const texture = await new TextureLoader().loadAsync(url);
                  if (texture.image.width !== entry.width || texture.image.height !== entry.height) {
                    texture.dispose(); throw new Error(`Native facial atlas dimensions changed: ${id}`);
                  }
                  texture.generateMipmaps = false; texture.minFilter = LinearFilter; return texture;
                } finally { URL.revokeObjectURL(url); }
              })().catch(error => { if (this.textures.get(key) === pending) this.textures.delete(key); throw error; });
              this.textures.set(key, pending);
            }
            return pending;
          }));
          const failure = textureResults.find(result => result.status === 'rejected');
          if (failure?.status === 'rejected') throw failure.reason;
          if (this.disposed) throw new Error('Native facial library is disposed');
          const textures = textureResults.map(result => (result as PromiseFulfilledResult<Texture>).value);
          const masked = Object.keys(graph.modifiers).length > 0;
          this.graphs.set(id, new CombatGraphLibrary(prepareFaceGraph(graph), textures, masked, masked ? 'none' : 'isolated-face-target'));
          retained = true;
        } finally { if (!retained) this.releaseTextures(keys); }
      })().finally(() => this.pending.delete(id));
      this.pending.set(id, pending);
    }
    await pending;
  }

  create(id: string, object: Object3D, animation: () => FaceAnimationState) {
    const data = this.manifest?.actors[id];
    if (!data) return undefined;
    const graph = this.graphs.get(id);
    if (!graph) throw new Error(`Native facial graph not prepared: ${id}`);
    const instance = new NativeFaceInstance(id, data, graph, animation, () => this.instances.delete(instance));
    try { instance.attach(object); this.instances.add(instance); return instance; }
    catch (error) { instance.dispose(); throw error; }
  }

  render(renderer: WebGLRenderer) { for (const instance of this.instances) instance.render(renderer); }
  get diagnostics() { return { actors: this.graphs.size, active: this.instances.size, textures: this.textures.size, instances: [...this.instances].map(instance => instance.diagnostics) }; }
  dispose() {
    this.disposed = true;
    for (const instance of [...this.instances]) instance.dispose();
    for (const graph of this.graphs.values()) for (const geometry of graph.geometries.values()) geometry.dispose();
    for (const texture of this.textures.values()) void texture.then(value => value.dispose(), () => {});
    this.graphs.clear(); this.textures.clear(); this.textureUsers.clear();
  }
}
