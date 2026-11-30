import {
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { ActorModel } from './models';

export const SKIN_SELECTOR_PORTRAIT_BUILD = {
  version: '70.647.1',
  fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  nodePrefix: 'portrait_small',
} as const;

export interface SkinSelectorPortraitIndexPin {
  path: string;
  sha256: string;
}

export interface SkinSelectorPortraitIndex {
  build: { version: string; fingerprint: string };
  apkSha256: string;
  cameras: Record<string, { path: string; sha256: string; sourceSha256: string }>;
  baseRoster: Record<string, {
    character: string;
    defaultSkin: string;
    skinConf: string;
    profileAnim: string;
    rawCharacter: string;
    characterReferences: string[];
    portraitCameraFile: string | null;
    portraitCameraFileSourceValue?: string | null;
    cameraStatus: string;
  }>;
}

export interface SelectorPortraitCamera {
  sourceSha256: string;
  nodeName: string;
  nodePrefix: typeof SKIN_SELECTOR_PORTRAIT_BUILD.nodePrefix;
  node: {
    translation: [number, number, number];
    rotation: [number, number, number, number];
    scale: [number, number, number];
    matrixWorld: number[];
  };
  cameraBinding: {
    kind: string;
    nodeIndex: number;
    nodeName: string;
    relation?: string;
    matrixWorld: number[];
    sourceHierarchy: Array<{ index: number; name?: string; parentIndex?: number; localMatrix: number[] }>;
  };
  camera: {
    type: string;
    perspective: {
      aspectRatio: number;
      yfov: number;
      znear: number;
      zfar: number;
    };
  };
}

export interface SelectorPortraitRenderInput {
  actor: ActorModel;
  camera: SelectorPortraitCamera;
  profileAction: string;
  width: number;
  height: number;
  referenceViewport?: { width: number; height: number; offsetX: number; offsetY: number };
  renderFaces?: (renderer: WebGLRenderer) => void;
}

interface SkinSelectorPortraitCameraDocument {
  build: { version: string; fingerprint: string };
  apkSha256: string;
  source: { file: string; sha256: string; bytes: number };
  selector: { prefix: string; selectedNodeName: string; nodeMatchRva: string };
  node: SelectorPortraitCamera['node'] & { name: string; sourceHierarchy?: unknown[] };
  cameraBinding: SelectorPortraitCamera['cameraBinding'];
  camera: SelectorPortraitCamera['camera'];
}

const consumedPortraitActors = new WeakSet<ActorModel>();
const checkedJsonCache = new Map<string, Promise<unknown>>();

async function fetchPinnedJson<T>(path: string, sha256: string, fetcher: typeof fetch): Promise<T> {
  const cached = checkedJsonCache.get(`${path}:${sha256}`);
  if (cached) return cached as Promise<T>;
  const request = (async () => {
    if (!/^\/[a-z0-9/_-]+\.json$/i.test(path) || !/^[a-f0-9]{64}$/.test(sha256)) {
      throw new Error('Skin selector portrait asset pin is malformed');
    }
    const response = await fetcher(path);
    if (!response.ok) throw new Error(`Skin selector portrait asset is unavailable: ${path} (${response.status})`);
    const bytes = await response.arrayBuffer();
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(value => value.toString(16).padStart(2, '0')).join('');
    if (digest !== sha256) throw new Error(`Skin selector portrait asset hash changed: ${path}`);
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  })();
  checkedJsonCache.set(`${path}:${sha256}`, request);
  try { return await request as T; }
  catch (error) { checkedJsonCache.delete(`${path}:${sha256}`); throw error; }
}

export async function loadSelectorPortraitIndex(
  indexPin: SkinSelectorPortraitIndexPin,
  fetcher: typeof fetch = fetch,
): Promise<SkinSelectorPortraitIndex> {
  const index = await fetchPinnedJson<SkinSelectorPortraitIndex>(indexPin.path, indexPin.sha256, fetcher);
  if (index.build.version !== SKIN_SELECTOR_PORTRAIT_BUILD.version
    || index.build.fingerprint !== SKIN_SELECTOR_PORTRAIT_BUILD.fingerprint
    || index.apkSha256 !== SKIN_SELECTOR_PORTRAIT_BUILD.apkSha256) {
    throw new Error('Skin selector portrait index belongs to a different APK build');
  }
  if (!index.cameras || typeof index.cameras !== 'object'
    || !index.baseRoster || typeof index.baseRoster !== 'object') {
    throw new Error('Skin selector portrait index is missing its camera or base roster map');
  }
  for (const [brawlerId, profile] of Object.entries(index.baseRoster)) {
    if (!profile.character || !profile.skinConf || typeof profile.profileAnim !== 'string'
      || (profile.portraitCameraFile !== null && typeof profile.portraitCameraFile !== 'string')) {
      throw new Error(`Skin selector portrait base profile is malformed: ${brawlerId}`);
    }
  }
  return index;
}

export async function loadSelectorPortraitCamera(
  cameraFile: string,
  indexPin: SkinSelectorPortraitIndexPin,
  fetcher: typeof fetch = fetch,
): Promise<SelectorPortraitCamera> {
  const index = await loadSelectorPortraitIndex(indexPin, fetcher);
  const entry = index.cameras[cameraFile];
  if (!entry) throw new Error(`Skin selector PortraitCameraFile is not published: ${cameraFile}`);
  const document = await fetchPinnedJson<SkinSelectorPortraitCameraDocument>(entry.path, entry.sha256, fetcher);
  if (document.apkSha256 !== index.apkSha256 || document.source.sha256 !== entry.sourceSha256
    || document.source.file !== cameraFile || document.selector.prefix !== SKIN_SELECTOR_PORTRAIT_BUILD.nodePrefix
    || document.selector.selectedNodeName !== document.node.name || !document.node.name.startsWith(document.selector.prefix)
    || !Array.isArray(document.node.matrixWorld) || document.node.matrixWorld.length !== 16
    || !document.node.matrixWorld.every(Number.isFinite)
    || !document.cameraBinding || !Number.isInteger(document.cameraBinding.nodeIndex)
    || typeof document.cameraBinding.nodeName !== 'string'
    || !Array.isArray(document.cameraBinding.matrixWorld) || document.cameraBinding.matrixWorld.length !== 16
    || !document.cameraBinding.matrixWorld.every(Number.isFinite)
    || !Array.isArray(document.cameraBinding.sourceHierarchy)) {
    throw new Error(`Skin selector portrait camera source binding changed: ${cameraFile}`);
  }
  return {
    sourceSha256: document.source.sha256,
    nodeName: document.node.name,
    nodePrefix: SKIN_SELECTOR_PORTRAIT_BUILD.nodePrefix,
    cameraBinding: document.cameraBinding,
    node: {
      translation: document.node.translation,
      rotation: document.node.rotation,
      scale: document.node.scale,
      matrixWorld: document.node.matrixWorld,
    },
    camera: document.camera,
  };
}

export class SkinSelectorPortraitRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera();
  private disposed = false;

  constructor(canvas?: HTMLCanvasElement) {
    this.canvas = canvas ?? document.createElement('canvas');
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearColor(0x000000, 0);
  }

  async renderPortrait({ actor, camera, profileAction, width, height, referenceViewport, renderFaces }: SelectorPortraitRenderInput): Promise<Blob> {
    if (this.disposed) throw new Error('Skin selector portrait renderer has been disposed');
    if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
      throw new Error(`Invalid native skin portrait viewport: ${width}x${height}`);
    }
    if (!camera.nodeName.startsWith(camera.nodePrefix)) {
      throw new Error(`PortraitCameraFile node does not match selector prefix: ${camera.nodeName}`);
    }
    if (!profileAction || !actor.actions.has(profileAction)) {
      throw new Error(`Selector actor is missing its resolved ProfileAnim clip ${JSON.stringify(profileAction)} (actions: ${[...actor.actions.keys()].join(', ')})`);
    }
    if (consumedPortraitActors.has(actor)) throw new Error('Selector portrait actors are single-use; create a fresh actor instance for each PNG');
    if (actor.root.parent) throw new Error('Selector portrait actor is already attached to a scene');
    consumedPortraitActors.add(actor);
    let attached = false;
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      this.renderer.setViewport(0, 0, width, height);
      this.renderer.setScissor(0, 0, width, height);
      this.renderer.setScissorTest(true);
      this.renderer.clear(true, true, true);

      const projection = camera.camera.perspective;
      this.camera.fov = projection.yfov * 180 / Math.PI;
    this.camera.clearViewOffset();
    this.camera.aspect = referenceViewport ? referenceViewport.width / referenceViewport.height : width / height;
      this.camera.near = projection.znear;
      this.camera.far = projection.zfar;
      if (camera.cameraBinding.matrixWorld.length !== 16) {
        throw new Error(`PortraitCameraFile lens node has an invalid composed world matrix: ${camera.nodeName}`);
      }
      this.camera.matrixAutoUpdate = false;
      this.camera.matrix.fromArray(camera.cameraBinding.matrixWorld);
    if (referenceViewport) {
      const ref = referenceViewport;
      if (![ref.width, ref.height, ref.offsetX, ref.offsetY].every(Number.isFinite) || ref.width <= 0 || ref.height <= 0)
        throw new Error('Invalid skin portrait projection reference');
      this.camera.setViewOffset(ref.width, ref.height, ref.offsetX, ref.offsetY, width, height);
    }
    this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);

      actor.mixer.stopAllAction();
      const action = actor.actions.get(profileAction)!;
      action.reset();
      action.setEffectiveWeight(1);
      action.play();
      actor.current = profileAction;
      actor.update(0);
      actor.root.updateMatrixWorld(true);

      if (renderFaces) renderFaces(this.renderer);
      this.scene.add(actor.root);
      attached = true;
      this.renderer.render(this.scene, this.camera);
      return await this.toPngBlob();
    } finally {
      if (attached || actor.root.parent === this.scene) this.scene.remove(actor.root);
      actor.stop();
      this.renderer.setScissorTest(false);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private toPngBlob(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode selector portrait canvas as PNG'));
      }, 'image/png');
    });
  }
}
