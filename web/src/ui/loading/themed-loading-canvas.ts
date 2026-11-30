import type { NativeUI } from '../core/native';
import { NativeBackgroundStage } from '../core/native-background-stage';
import { nativeViewport } from '../core/native-viewport';
import { THEMED_LOADING } from './themed-loading';

export function loadingArtworkRoot(native: NativeUI) {
  const data = native.data, root = data.clips[data.exports.loading_screen];
  const element = root?.frames[0]?.[0];
  if (data.source.sourceSha256 !== THEMED_LOADING.Thunderfrogs.sourceSha256
    || !element || element[0] !== 0 || root.names[0] !== '' || root.blending[0] !== 0 || !data.shapes[root.children[0]]
    || data.matrices[element[1]]?.join(',') !== '1,0,0,1,0,0'
    || data.colors[element[2]]?.join(',') !== '255,255,255,255,0,0,0') {
    throw new Error('Loading illustration source binding changed');
  }
  return root.children[0];
}

export function loadingArtworkProjection(width: number, height: number, ratio: number) {
  if (!Number.isFinite(ratio) || ratio <= 0) throw new Error('Invalid loading pixel ratio');
  const view = nativeViewport(width, height), pixelRatio = Math.min(ratio, 2), scale = view.scale * pixelRatio;
  return { width: Math.max(1, Math.round(width * pixelRatio)), height: Math.max(1, Math.round(height * pixelRatio)),
    matrix: [scale, 0, 0, scale, Math.floor(view.width / 2) * scale, Math.floor(view.height / 2) * scale] as const };
}

export class ThemedLoadingCanvas {
  readonly canvas = document.createElement('canvas');
  onChange: (() => void) | null = null;
  private readonly abort = new AbortController();
  private stage: NativeBackgroundStage | null = null;
  private disposed = false;
  private failed = false;
  private lost = false;
  private dimensions = '';

  static async create(native: NativeUI) {
    const root = loadingArtworkRoot(native), bitmaps = new Map<number, ImageBitmap>();
    const textures = new Set(native.data.shapes[root].map(command => command.texture));
    const results = await Promise.allSettled([...textures].map(async id => {
      const texture = native.data.textures[id];
      if (!texture) throw new Error('Loading texture binding is missing');
      if (!texture.sha256 || !/^[a-f0-9]{64}$/.test(texture.sha256)) throw new Error('Loading texture identity is missing');
      const response = await fetch(texture.path);
      if (!response.ok) throw new Error(`Loading texture returned HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
      if (digest !== texture.sha256) throw new Error('Loading texture identity changed');
      const bitmap = await createImageBitmap(new Blob([bytes]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      if (bitmap.width !== texture.width || bitmap.height !== texture.height) { bitmap.close(); throw new Error('Loading texture dimensions changed'); }
      bitmaps.set(id, bitmap);
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') {
      for (const bitmap of bitmaps.values()) bitmap.close();
      throw new Error('The loading artwork could not be loaded. Try again.', { cause: failure.reason });
    }
    try { return new ThemedLoadingCanvas(native, root, bitmaps); }
    catch {
      for (const bitmap of bitmaps.values()) bitmap.close();
      return null;
    }
  }

  private constructor(private readonly native: NativeUI, private readonly root: number, private readonly bitmaps: Map<number, ImageBitmap>) {
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.dataset.loadingArtwork = 'gpu';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault(); this.lost = true; this.stage = null; this.canvas.style.display = 'none'; this.onChange?.();
    }, { signal: this.abort.signal });
    this.canvas.addEventListener('webglcontextrestored', () => {
      if (this.disposed || this.failed) return;
      try {
        this.stage = this.makeStage(); this.lost = false; this.dimensions = ''; this.onChange?.();
      } catch { this.fail(); }
    }, { signal: this.abort.signal });
    try { this.stage = this.makeStage(); }
    catch (cause) { this.abort.abort(); throw cause; }
  }

  get active() { return !this.disposed && !this.failed && !this.lost && this.stage !== null; }

  private makeStage() {
    return new NativeBackgroundStage(this.canvas, this.native.data, this.root, this.bitmaps, { transparent: true });
  }

  mount(host: HTMLElement) {
    if (!this.active) return;
    host.prepend(this.canvas); this.canvas.style.display = 'block';
    try {
      const ratio = devicePixelRatio || 1, dimensions = `${innerWidth}/${innerHeight}/${ratio}`;
      if (dimensions === this.dimensions) return;
      const projection = loadingArtworkProjection(innerWidth, innerHeight, ratio);
      this.canvas.width = projection.width; this.canvas.height = projection.height;
      this.stage!.render(0, projection.matrix); this.dimensions = dimensions;
    } catch { this.fail(); }
  }

  private fail() {
    if (this.disposed || this.failed) return;
    this.failed = true; this.abort.abort(); this.stage?.dispose(); this.stage = null;
    for (const bitmap of this.bitmaps.values()) bitmap.close(); this.bitmaps.clear();
    this.canvas.remove(); this.onChange?.();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.onChange = null; this.abort.abort(); this.stage?.dispose(); this.stage = null;
    for (const bitmap of this.bitmaps.values()) bitmap.close(); this.bitmaps.clear();
    this.canvas.remove();
  }
}
