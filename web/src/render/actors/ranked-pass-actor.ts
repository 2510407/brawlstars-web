import { NoToneMapping, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three';
import type { NativeUI } from '../../ui/core/native';
import { SkinActorLibrary } from './skin-actors';
import { presentationCamera } from './presentation';

export class RankedPassActor {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera();
  private readonly renderer = new WebGLRenderer({ alpha: true, antialias: true });
  private readonly actor: ReturnType<SkinActorLibrary['presentation']>;
  private target: HTMLElement | null = null;
  private request = 0;
  private previous: number | null = null;
  private disposed = false;
  private paused = false;
  private readonly abort = new AbortController();
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');

  private constructor(private readonly library: SkinActorLibrary, private readonly native: NativeUI, private readonly path: string) {
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearColor(0, 0);
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none';
    this.actor = library.presentation('home');
    this.actor.sequence('lobby', 'idle');
    this.actor.update(0);
    this.scene.add(this.actor.root);
    document.addEventListener('visibilitychange', this.schedule, { signal: this.abort.signal });
    this.reduced.addEventListener('change', this.schedule, { signal: this.abort.signal });
  }

  static async load(native: NativeUI, path: string) {
    const library = await SkinActorLibrary.load('BaseballRankedProgrsesionSkinLevel9');
    try { return new RankedPassActor(library, native, path); }
    catch (error) { library.dispose(); throw error; }
  }

  mount(target: HTMLElement) {
    if (this.disposed) return;
    this.target = target;
    target.replaceChildren(this.renderer.domElement);
    const field = this.native.data.texts[this.native.findPath(this.path)!];
    const parent = this.native.data.clips[this.native.findPath(this.path.slice(0, this.path.lastIndexOf('/')))!];
    const slot = parent.names.indexOf(this.path.split('/').at(-1)!);
    const entry = parent.frames[0].find(([child]) => child === slot)!;
    const [a, b, c, d, tx, ty] = this.native.data.matrices[entry[1]], determinant = a * d - b * c;
    if (Math.abs(determinant) < 1e-8) throw new Error('Ranked actor source anchor is singular');
    const width = field.right - field.left, height = field.bottom - field.top;
    const x = (-tx * d + c * ty) / determinant - field.left;
    const y = (-a * ty + b * tx) / determinant - field.top;
    presentationCamera({ x, y, width, height, context: 'home' }, width, height, this.camera);
    const holder = target.parentElement as unknown as SVGForeignObjectElement;
    const transform = (holder.parentElement as unknown as SVGGraphicsElement).getScreenCTM();
    if (!transform) throw new Error('Ranked actor source viewport is detached');
    const inverse = transform.inverse();
    const corners = [[0, 0], [innerWidth, 0], [0, innerHeight], [innerWidth, innerHeight]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(inverse));
    const left = Math.floor(Math.min(...corners.map(point => point.x)) - field.left);
    const top = Math.floor(Math.min(...corners.map(point => point.y)) - field.top);
    const window = { left, top, width: Math.ceil(Math.max(...corners.map(point => point.x)) - field.left) - left, height: Math.ceil(Math.max(...corners.map(point => point.y)) - field.top) - top };
    const view = this.camera.view!;
    this.camera.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX + window.left, view.offsetY + window.top, window.width, window.height);
    const ratio = target.getBoundingClientRect().width / Number(holder.getAttribute('width'));
    holder.setAttribute('x', String(field.left + window.left)); holder.setAttribute('y', String(field.top + window.top));
    holder.setAttribute('width', String(window.width)); holder.setAttribute('height', String(window.height));
    this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none';
    this.renderer.setPixelRatio(Math.min(3, Math.max(1, ratio * devicePixelRatio)));
    this.renderer.setSize(window.width, window.height, false);
    this.draw(0);
    this.schedule();
  }

  private draw(dt: number) {
    this.actor.update(dt);
    this.library.renderFaces(this.renderer);
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
  }
  private schedule = () => {
    cancelAnimationFrame(this.request); this.request = 0; this.previous = null;
    if (!this.disposed && !this.paused && this.target?.isConnected && !document.hidden && !this.reduced.matches) this.request = requestAnimationFrame(this.tick);
  };
  private tick = (now: number) => {
    this.request = 0;
    if (this.disposed || this.paused || !this.target?.isConnected || document.hidden || this.reduced.matches) { this.previous = null; return; }
    const dt = this.previous === null ? 0 : Math.min((now - this.previous) / 1000, 0.1);
    this.previous = now; this.draw(dt); this.request = requestAnimationFrame(this.tick);
  };
  setPaused(paused: boolean) { this.paused = paused; this.schedule(); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.abort.abort(); cancelAnimationFrame(this.request);
    this.actor.stop(); this.scene.clear(); this.library.dispose(); this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
