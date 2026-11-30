import type { NativeData } from '../core/native';
import { NativeBackgroundStage, type NativeBackgroundStageOptions } from '../core/native-background-stage';
import { nativeViewport } from '../core/native-viewport';

export interface BackgroundView { width: number; height: number; scale: number }
export interface BackgroundPlacement { x: number; y: number; scale: number }
export type BackgroundProjection = (view: BackgroundView) => BackgroundPlacement;

export class LobbyBackgroundCanvas {
  private readonly canvas = document.createElement('canvas');
  private readonly abort = new AbortController();
  private stage: NativeBackgroundStage | null = null;
  private elapsed = 0;
  private previous: number | null = null;
  private drawnTick = -1;
  private lost = false;
  private failed = false;
  private disposed = false;
  private dimensions = '';
  private matrix: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];

  static async create(host: HTMLElement, data: NativeData, root: string, onError: (error: Error) => void,
    projection: 'lobby' | 'screen-center' | 'hero-right' | BackgroundProjection = 'lobby', stageOptions: NativeBackgroundStageOptions = {}, acquisitionSignal?: AbortSignal) {
    const bitmaps = new Map<number, ImageBitmap>();
    const results = await Promise.allSettled(Object.entries(data.textures).map(async ([key, texture]) => {
      if (!texture.sha256 || !/^[a-f0-9]{64}$/.test(texture.sha256)) throw new Error('Lobby texture identity is missing');
      const response = await fetch(texture.path, { signal: acquisitionSignal });
      if (!response.ok) throw new Error(`Lobby texture returned HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
      if (hash !== texture.sha256) throw new Error('Lobby texture identity changed');
      if (acquisitionSignal?.aborted) throw new DOMException('Background acquisition cancelled', 'AbortError');
      const bitmap = await createImageBitmap(new Blob([bytes]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      if (acquisitionSignal?.aborted) { bitmap.close(); throw new DOMException('Background acquisition cancelled', 'AbortError'); }
      if (bitmap.width !== texture.width || bitmap.height !== texture.height) { bitmap.close(); throw new Error('Lobby texture dimensions changed'); }
      bitmaps.set(Number(key), bitmap);
    }));
    try {
      const rejected = results.find(result => result.status === 'rejected');
      if (rejected?.status === 'rejected') throw rejected.reason;
      if (acquisitionSignal?.aborted) throw new DOMException('Background acquisition cancelled', 'AbortError');
      if (!host.isConnected) throw new Error('Lobby canvas host was removed during loading');
      return new LobbyBackgroundCanvas(host, data, root, bitmaps, onError, projection, stageOptions);
    } catch (cause) {
      for (const bitmap of bitmaps.values()) bitmap.close();
      throw new Error('The lobby artwork could not be loaded. Try again.', { cause });
    }
  }

  private constructor(host: HTMLElement, private readonly data: NativeData, private readonly root: string,
    private readonly bitmaps: ReadonlyMap<number, ImageBitmap>, private readonly onError: (error: Error) => void,
    private readonly projection: 'lobby' | 'screen-center' | 'hero-right' | BackgroundProjection,
    private readonly stageOptions: NativeBackgroundStageOptions) {
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
    const options = { signal: this.abort.signal };
    this.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault(); this.lost = true; this.previous = null;
      this.stage = null;
    }, options);
    this.canvas.addEventListener('webglcontextrestored', () => {
      if (this.disposed || this.failed) return;
      try {
        this.stage = new NativeBackgroundStage(this.canvas, this.data, this.data.exports[this.root], this.bitmaps, this.stageOptions);
        this.lost = false; this.drawnTick = -1; this.previous = null;
      } catch (cause) { this.fail(cause); }
    }, options);
    document.addEventListener('visibilitychange', () => { this.previous = null; }, options);
    try {
      this.stage = new NativeBackgroundStage(this.canvas, data, data.exports[root], bitmaps, this.stageOptions);
      this.paint(false);
      host.replaceChildren(this.canvas);
      this.previous = performance.now();
    } catch (cause) {
      this.stage?.dispose(); this.abort.abort(); this.canvas.remove(); throw cause;
    }
  }

  get ready() { return !this.disposed && !this.failed && !this.lost && this.stage !== null; }

  update(now: number, paused: boolean, covered: boolean, reduced: boolean) {
    if (this.disposed || this.failed || this.lost) return;
    if (!Number.isFinite(now)) { this.fail(new Error('Invalid lobby animation timestamp')); return; }
    const suspended = paused || document.hidden || reduced;
    if (!suspended && this.previous !== null) this.elapsed += Math.max(0, now - this.previous);
    this.previous = suspended ? null : now;
    if (covered || document.hidden) return;
    try { this.paint(reduced); } catch (cause) { this.fail(cause); }
  }

  private paint(reduced: boolean) {
    const width = Math.max(1, innerWidth), height = Math.max(1, innerHeight);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const dimensions = `${width}/${height}/${ratio}`;
    if (dimensions !== this.dimensions) {
      this.canvas.width = Math.max(1, Math.round(width * ratio));
      this.canvas.height = Math.max(1, Math.round(height * ratio));
      const view = nativeViewport(width, height), scale = view.scale * ratio;
      let x: number, y: number, multiplier: number;
      if (typeof this.projection === 'function') {
        const placement = this.projection(view);
        if (!placement || ![placement.x, placement.y, placement.scale].every(Number.isFinite) || placement.scale <= 0) {
          throw new Error('Background projection returned non-finite placement');
        }
        ({ x, y, scale: multiplier } = placement);
      } else {
        const cover = this.projection === 'lobby' ? Math.max(view.width / 1024, view.height / 576) : 1;
        x = this.projection === 'hero-right' ? view.width : this.projection === 'lobby' ? view.width / 2 : Math.floor(view.width / 2);
        y = this.projection === 'lobby' ? view.height / 2 : Math.floor(view.height / 2);
        multiplier = cover;
      }
      const matrix: [number, number, number, number, number, number] = [scale * multiplier, 0, 0, scale * multiplier, x * scale, y * scale];
      if (!matrix.every(Number.isFinite)) throw new Error('Background projection matrix is non-finite');
      this.matrix = matrix;
      this.dimensions = dimensions; this.drawnTick = -1;
    }
    const tick = reduced ? 0 : Math.floor(this.elapsed * 60 / 1000);
    if (tick !== this.drawnTick) {
      this.stage!.render(reduced ? 0 : this.elapsed / 1000, this.matrix);
      this.drawnTick = tick;
    }
  }

  private fail(cause: unknown) {
    if (this.failed || this.disposed) return;
    this.failed = true; this.stage?.dispose(); this.stage = null;
    this.abort.abort();
    for (const bitmap of this.bitmaps.values()) bitmap.close();
    this.onError(new Error('The lobby artwork could not be rendered. Reload to restore it.', { cause }));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.abort.abort(); this.stage?.dispose(); this.stage = null;
    for (const bitmap of this.bitmaps.values()) bitmap.close();
    this.canvas.remove();
  }
}
