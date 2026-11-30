import { AnimationMixer, Color, LinearFilter, Material, Mesh, Object3D, OrthographicCamera, Scene, Texture, TextureLoader, Vector4, WebGLRenderer, WebGLRenderTarget, type AnimationAction } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CombatClip, CombatGraphLibrary, type CombatGraph } from '../combat/combat-clip';
import { configureNativeAction, nativeAnimationClip, type NativeAnimationBinding } from './native-animation';
import { NativeActorMaterial, NativeMaterialLibrary } from '../materials/native-materials';

export const STARR_DROP_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  manifest: '/assets/starr-drop/manifest.json', materialId: 'starr-drop',
  faceSourceSha256: '9666b18b5b02a2437e95986f6b7257364e4e8f6780d32649891fb7914f099dbe',
  faceExtent: 512, faceUV: [2, 2, 0, -1], phases: ['intro', 'idle', 'miss', 'upgrade', 'open'],
} as const;
const POLICY = { maxReplayTicks: 12000, clockEpsilon: 1e-7 } as const;
export type StarrDropPhase = typeof STARR_DROP_BUILD.phases[number];
export interface StarrDropRange { start: number; end: number }
interface Container {
  rarity: number; background: string; phases: Record<StarrDropPhase, StarrDropRange>;
  faces: Record<'idle' | 'upgrade' | 'open', string>; source: Record<string, string>;
}
interface Manifest {
  build: { version: string; sha: string }; model: { model: string; modelSha256: string };
  materials: string; frameRate: number; frameCount: number; clip: string;
  containers: Record<string, Container>;
  faces: { path: string; sha256: string; sourceSha256: string; extent: number; uvTransform: number[] };
}

async function digest(bytes: ArrayBuffer) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join(''); }
async function bytes(path: string, sha256?: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Starr Drop asset ${path}: HTTP ${response.status}`);
  const result = await response.arrayBuffer();
  if (sha256 && await digest(result) !== sha256) throw new Error(`Starr Drop asset identity changed: ${path}`);
  return result;
}

export function advanceStarrDropFrame(range: StarrDropRange, frame: number, delta: number, fps: number, loop: boolean) {
  if (![range.start, range.end].every(Number.isInteger) || range.start < 0 || range.end < range.start || ![frame, delta, fps].every(Number.isFinite) || frame < range.start || delta < 0 || fps < 0) throw new Error('Invalid Starr Drop animation clock');
  if (frame >= range.end) return frame;
  let next = fps >= 0.0001 ? frame + fps * delta : range.end;
  if (loop && next >= range.end) next = next - range.end + range.start;
  else if (!loop && next > range.end) next = range.end;
  return next;
}

export class StarrDropInstance {
  readonly root: Object3D;
  readonly faceTarget: WebGLRenderTarget;
  private readonly mixer: AnimationMixer;
  private body: AnimationAction | null = null;
  private readonly materials = new Set<NativeActorMaterial>();
  private readonly scene = new Scene();
  private readonly camera: OrthographicCamera;
  private face: CombatClip | null = null;
  private faceName = '';
  private faceTime = 0;
  private faceTick = -1;
  private faceFrame = 0;
  private faceDirty = true;
  private faceParts = '';
  private phase: StarrDropPhase = 'intro';
  private frame = 0;
  private container: Container;
  private containerName: string;
  private disposed = false;

  constructor(private readonly manifest: Manifest, model: GLTF, private readonly faces: CombatGraphLibrary,
    materials: NativeMaterialLibrary, name: string, private readonly release: () => void) {
    this.containerName = name; this.container = this.requireContainer(name);
    this.root = clone(model.scene); this.root.name = `starr-drop:${name}`;
    this.mixer = new AnimationMixer(this.root);
    this.faceTarget = new WebGLRenderTarget(STARR_DROP_BUILD.faceExtent, STARR_DROP_BUILD.faceExtent, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.faceTarget.texture.name = 'starr-drop-face';
    this.camera = new OrthographicCamera(0, STARR_DROP_BUILD.faceExtent, STARR_DROP_BUILD.faceExtent, 0, 0.1, 10);
    this.camera.position.z = 1; this.camera.updateMatrixWorld(true);
    try {
      materials.apply(STARR_DROP_BUILD.materialId, this.root, manifest.model.modelSha256);
      this.root.traverse(node => {
        if (!(node instanceof Mesh)) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          if (!(material instanceof NativeActorMaterial)) throw new Error('Starr Drop material is unresolved');
          material.setFace(this.faceTarget.texture, new Vector4(...STARR_DROP_BUILD.faceUV));
          this.materials.add(material);
        }
      });
      if (!this.materials.size) throw new Error('Starr Drop mesh is missing');
      this.prepareBody(model); this.play('intro');
    } catch (error) { this.dispose(); throw error; }
  }

  private requireContainer(name: string) {
    const container = this.manifest.containers[name];
    if (!container) throw new Error(`Starr Drop container is unresolved: ${name}`);
    return container;
  }

  private prepareBody(model: GLTF) {
    const source = model.animations.find(clip => clip.name === this.manifest.clip);
    if (!source) throw new Error('Starr Drop source animation is missing');
    const last = this.manifest.frameCount - 1;
    const binding: NativeAnimationBinding = { reference: STARR_DROP_BUILD.materialId, field: 'sourceFrame', clip: this.manifest.clip, file: this.manifest.model.model,
      frameRate: this.manifest.frameRate, frameCount: this.manifest.frameCount, poseOnly: false, sourceStart: 0, sourceEnd: last,
      start: 0, end: last, speed: 1, looping: false, fadeSeconds: 0 };
    this.body = this.mixer.clipAction(nativeAnimationClip(source, 'starr-drop-source', binding));
    configureNativeAction(this.body, binding, true);
  }

  private expression(name: string) {
    this.face?.dispose(); this.scene.clear();
    this.face = new CombatClip(this.faces, name); this.scene.add(this.face.root);
    this.faceName = name; this.faceTime = 0; this.faceTick = -1; this.faceParts = ''; this.faceDirty = true;
    this.sampleFace();
  }

  private sampleFace() {
    const root = this.faces.graph.clips[this.faces.graph.exports[this.faceName]];
    if (!root || !this.face) throw new Error('Starr Drop expression is unresolved');
    const tick = Math.floor(this.faceTime * root.fps + POLICY.clockEpsilon);
    if (tick - this.faceTick > POLICY.maxReplayTicks) throw new Error('Starr Drop facial clock cannot replay this time jump');
    for (let current = this.faceTick + 1; current <= tick; current++) {
      this.faceFrame = Math.min(root.frames.length - 1, current);
      this.face.update(current / root.fps, this.faceFrame, this.camera, 1, 0, 1);
    }
    this.faceTick = tick;
    const parts = JSON.stringify(this.face.lastParts);
    if (parts !== this.faceParts) { this.faceParts = parts; this.faceDirty = true; }
  }

  private sampleBody() {
    this.body!.time = Math.min(this.frame, this.manifest.frameCount - 1) / this.manifest.frameRate;
    this.mixer.update(0); this.root.updateMatrixWorld(true);
  }

  play(phase: StarrDropPhase, containerName: string = this.containerName) {
    if (this.disposed) throw new Error('Starr Drop instance is disposed');
    if (!STARR_DROP_BUILD.phases.includes(phase)) throw new Error(`Starr Drop phase is unresolved: ${phase}`);
    const next = this.requireContainer(containerName);
    this.container = next; this.containerName = containerName; this.root.name = `starr-drop:${containerName}`;
    this.phase = phase; this.frame = next.phases[phase].start;
    this.mixer.stopAllAction();
    this.body!.reset().play(); this.body!.paused = true;
    if (!this.face || phase === 'intro' || phase === 'upgrade' || phase === 'open') this.expression(next.faces[phase === 'upgrade' || phase === 'open' ? phase : 'idle']);
    this.sampleBody();
  }

  update(delta: number) {
    if (this.disposed) return;
    if (!Number.isFinite(delta) || delta < 0) throw new Error('Invalid Starr Drop time delta');
    this.frame = advanceStarrDropFrame(this.container.phases[this.phase], this.frame, delta, this.manifest.frameRate, this.phase === 'idle');
    if (this.phase !== 'idle' && this.phase !== 'open' && this.frame >= this.container.phases[this.phase].end) this.play('idle');
    else this.sampleBody();
    this.faceTime += delta;
    const root = this.faces.graph.clips[this.faces.graph.exports[this.faceName]];
    if (this.faceTime * root.fps + POLICY.clockEpsilon >= root.frames.length) this.expression(this.container.faces.idle);
    else this.sampleFace();
  }

  renderFace(renderer: WebGLRenderer) {
    if (this.disposed || !this.faceDirty) return;
    const target = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    const color = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha();
    const viewport = renderer.getViewport(new Vector4()), scissor = renderer.getScissor(new Vector4()), scissorTest = renderer.getScissorTest();
    try {
      renderer.setRenderTarget(this.faceTarget); renderer.setScissorTest(false); renderer.setClearColor(0, 0);
      renderer.autoClear = false; renderer.clear(); renderer.render(this.scene, this.camera); this.faceDirty = false;
    } finally {
      renderer.setRenderTarget(target); renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      renderer.setClearColor(color, alpha); renderer.autoClear = autoClear;
    }
  }

  get diagnostics() { return { container: this.containerName, rarity: this.container.rarity, phase: this.phase, frame: this.frame, face: this.faceName, faceFrame: this.faceFrame, faceTick: this.faceTick, faceParts: this.face?.lastParts.length ?? 0, disposed: this.disposed }; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.face?.dispose(); this.scene.clear(); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root);
    this.materials.forEach(material => material.dispose()); this.materials.clear(); this.faceTarget.dispose(); this.root.removeFromParent(); this.release();
  }
}

export class StarrDropLibrary {
  private readonly materials = new NativeMaterialLibrary();
  private model: GLTF | null = null;
  private faces: CombatGraphLibrary | null = null;
  private manifest: Manifest | null = null;
  private readonly textures: Texture[] = [];
  private readonly instances = new Set<StarrDropInstance>();
  private disposed = false;

  static async load(build: { version: string; sha: string }) {
    const library = new StarrDropLibrary();
    try { await library.acquire(build); return library; }
    catch (error) { library.dispose(); throw error; }
  }

  private async acquire(build: { version: string; sha: string }) {
    const manifest: Manifest = JSON.parse(new TextDecoder().decode(await bytes(STARR_DROP_BUILD.manifest)));
    if (build.version !== STARR_DROP_BUILD.version || build.sha !== STARR_DROP_BUILD.fingerprint || manifest.build.version !== build.version || manifest.build.sha !== build.sha) throw new Error('Starr Drop data belongs to a different APK build');
    if (!Number.isFinite(manifest.frameRate) || manifest.frameRate <= 0 || !Number.isInteger(manifest.frameCount) || manifest.frameCount < 2 || manifest.faces.extent !== STARR_DROP_BUILD.faceExtent || JSON.stringify(manifest.faces.uvTransform) !== JSON.stringify(STARR_DROP_BUILD.faceUV) || manifest.faces.sourceSha256 !== STARR_DROP_BUILD.faceSourceSha256) throw new Error('Starr Drop source layout changed');
    for (const container of Object.values(manifest.containers)) for (const phase of STARR_DROP_BUILD.phases) {
      const range = container.phases[phase];
      if (!range || ![range.start, range.end].every(Number.isInteger) || range.start < 0 || range.end < range.start || range.end >= manifest.frameCount) throw new Error('Starr Drop source interval changed');
    }
    this.manifest = manifest;
    const tasks = await Promise.allSettled([
      (async () => { await this.materials.load(build, manifest.materials); this.materials.require(STARR_DROP_BUILD.materialId); await this.materials.ensure(STARR_DROP_BUILD.materialId); })(),
      (async () => { this.model = await new GLTFLoader().parseAsync(await bytes(manifest.model.model, manifest.model.modelSha256), ''); })(),
      (async () => {
        const graph: CombatGraph = JSON.parse(new TextDecoder().decode(await bytes(manifest.faces.path, manifest.faces.sha256)));
        if (graph.build?.version !== build.version || graph.build.sha !== build.sha || graph.sourceSha256 !== manifest.faces.sourceSha256) throw new Error('Starr Drop facial source changed');
        for (const container of Object.values(manifest.containers)) for (const name of Object.values(container.faces)) if (!graph.clips[graph.exports[name]]) throw new Error(`Starr Drop expression is missing: ${name}`);
        const loads = await Promise.allSettled(graph.textures.map(async entry => {
          const atlas = await bytes(entry.path, (entry as typeof entry & { sha256: string }).sha256);
          const url = URL.createObjectURL(new Blob([atlas]));
          try {
            const texture = await new TextureLoader().loadAsync(url);
            texture.generateMipmaps = false; texture.minFilter = LinearFilter; this.textures.push(texture); return texture;
          } finally { URL.revokeObjectURL(url); }
        }));
        const failure = loads.find(result => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
        this.faces = new CombatGraphLibrary(graph, loads.map(result => (result as PromiseFulfilledResult<Texture>).value));
      })(),
    ]);
    const failure = tasks.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }

  create(container: string) {
    if (this.disposed || !this.manifest || !this.model || !this.faces) throw new Error('Starr Drop library is not ready');
    let instance: StarrDropInstance | undefined;
    instance = new StarrDropInstance(this.manifest, this.model, this.faces, this.materials, container, () => { if (instance) this.instances.delete(instance); });
    this.instances.add(instance); return instance;
  }

  get diagnostics() { return { ready: !!this.model && !!this.faces && !this.disposed, active: this.instances.size, materials: this.materials.diagnostics }; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; [...this.instances].forEach(instance => instance.dispose()); this.instances.clear(); this.materials.dispose();
    if (this.faces) for (const geometry of this.faces.geometries.values()) geometry.dispose();
    this.textures.forEach(texture => texture.dispose()); this.textures.length = 0;
    const materials = new Set<Material>(), textures = new Set<Texture>();
    this.model?.scene.traverse(node => {
      if (!(node instanceof Mesh)) return;
      node.geometry.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        materials.add(material); for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
      }
    });
    materials.forEach(material => material.dispose()); textures.forEach(texture => texture.dispose()); this.model = null; this.faces = null;
  }
}
