import type { NativeData } from '../core/native';
import { LobbyBackgroundCanvas, type BackgroundProjection } from '../lobby/lobby-background-canvas';

export class ShopBackgroundView {
  private readonly stagingHost = document.createElement('div');
  private readonly acquisitionAbort = new AbortController();
  private background: LobbyBackgroundCanvas | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private host: HTMLElement;
  private fallback: string;
  private epoch = 0;
  private disposed = false;
  private failed = false;

  constructor(host: HTMLElement, data: NativeData, root: string, projection: BackgroundProjection) {
    this.host = host;
    this.fallback = host.innerHTML;
    this.stagingHost.setAttribute('aria-hidden', 'true');
    this.stagingHost.setAttribute('data-shop-background-staging', '');
    this.stagingHost.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict';
    (document.body ?? document.documentElement).append(this.stagingHost);
    void this.acquire(data, root, projection, this.epoch);
  }

  private async acquire(data: NativeData, root: string, projection: BackgroundProjection, epoch: number) {
    try {
      const background = await LobbyBackgroundCanvas.create(this.stagingHost, data, root, () => this.fail(), projection, {}, this.acquisitionAbort.signal);
      if (this.disposed || epoch !== this.epoch) {
        background.dispose();
        this.stagingHost.remove();
        return;
      }
      this.background = background;
      const canvas = this.stagingHost.querySelector('canvas');
      if (!canvas) throw new Error('Shop background canvas was not created');
      this.canvas = canvas;
      this.host.replaceChildren(canvas);
      this.stagingHost.remove();
    } catch {
      if (!this.disposed && epoch === this.epoch) this.restoreFallback();
      this.background?.dispose();
      this.background = null;
      this.canvas = null;
      this.stagingHost.remove();
    }
  }

  bind(host: HTMLElement) {
    if (this.disposed || host === this.host) return;
    this.host = host;
    this.fallback = host.innerHTML;
    if (!this.failed && this.background && this.canvas) host.replaceChildren(this.canvas);
  }

  update(now: number, paused: boolean, reduced = false) {
    if (this.disposed || !this.background?.ready) return;
    this.background.update(now, paused, false, reduced);
  }

  dispose() {
    if (this.disposed) return;
    this.restoreFallback();
    this.disposed = true;
    this.acquisitionAbort.abort();
    this.epoch++;
    this.background?.dispose();
    this.background = null;
    this.canvas = null;
    this.stagingHost.remove();
  }

  private restoreFallback() {
    if (!this.disposed && this.host) this.host.innerHTML = this.fallback;
  }

  private fail() {
    this.failed = true;
    this.restoreFallback();
    this.background?.dispose();
    this.background = null;
    this.canvas = null;
  }
}
