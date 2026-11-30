import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { StarrDropInstance, StarrDropLibrary } from '../../render/actors/starr-drop';
import { type NativeAssets, viewport } from '../shell/native-assets';
import { type NativeState, type NativeUI } from '../core/native';
import { rewardTimeline } from './native-rewards';
import { STARR_OPENING_BUILD, StarrOpeningController, type StarrOpeningData } from './starr-opening-controller';

const POLICY = { maximumDelta: 0.1, maximumPixelRatio: 2, milliseconds: 1000, sampleRate: 60 } as const;
export interface StarrOpeningAssets { native: NativeUI; data: StarrOpeningData; library: StarrDropLibrary; images: HTMLImageElement[]; camera: { yfov: number; znear: number; zfar: number; position: number[] } }
export interface StarrOpeningOptions { finalContainer: string; tapCount?: number; randomInteger?: () => number }
interface Effect { name: string; layer: 'background' | 'foreground'; born: number }

export function openingFrames(native: NativeUI, rootName: string, seconds: number, first: number, last: number) {
  const clip = native.data.clips[native.data.exports[rootName]];
  if (!clip || !Number.isFinite(seconds) || seconds < 0 || ![first, last].every(Number.isInteger) || first < 0 || last < first || last >= clip.frames.length) throw new Error('Invalid Starr opening timeline');
  const frames = new Map<string, number>();
  const walk = (id: number, path: string, time: number, begin: number, end: number, stack: Set<number>) => {
    const current = native.data.clips[id]; if (!current) return;
    if (stack.has(id)) throw new Error(`Cyclic Starr opening timeline: ${path}`);
    const frame = Math.min(end, begin + Math.floor(time * current.fps));
    if (!current.frames[frame]) throw new Error(`Starr opening frame is unresolved: ${path}`);
    frames.set(path, frame);
    const next = new Set(stack).add(id);
    for (const [child] of current.frames[frame]) {
      let appeared = frame;
      while (appeared > begin && current.frames[appeared - 1].some(item => item[0] === child)) --appeared;
      const childId = current.children[child], childClip = native.data.clips[childId];
      if (childClip) walk(childId, `${path}/${current.names[child] || `@${child}`}`, Math.max(0, time - (appeared - begin) / current.fps), 0, childClip.frames.length - 1, next);
    }
  };
  walk(native.data.exports[rootName], rootName, seconds, first, last, new Set());
  return frames;
}

export class StarrOpeningView {
  readonly controller: StarrOpeningController;
  readonly instance: StarrDropInstance;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly abort = new AbortController();
  private readonly background = document.createElement('div');
  private readonly foreground = document.createElement('div');
  private readonly button = document.createElement('button');
  private readonly effects: Effect[] = [];
  private readonly templates = new Map<string, NativeState>();
  private elapsed = 0;
  private backgroundBorn = 0;
  private request = 0;
  private previous: number | null = null;
  private sampled = -1;
  private disposed = false;

  constructor(private readonly host: HTMLElement, private readonly assets: NativeAssets, options: StarrOpeningOptions,
    private readonly complete: () => void, private readonly failure: (error: Error) => void, private readonly sound: (name: string) => void = () => {}) {
    const opening = this.requireAssets();
    this.controller = new StarrOpeningController(opening.data, options.finalContainer, options.tapCount, options.randomInteger);
    this.instance = opening.library.create(this.controller.container);
    try { this.renderer = new WebGLRenderer({ alpha: true, antialias: true }); }
    catch (error) { this.instance.dispose(); throw error; }
    const projection = opening.camera;
    this.camera = new PerspectiveCamera(projection.yfov * 180 / Math.PI, 1, projection.znear, projection.zfar);
    this.camera.position.fromArray(projection.position); this.camera.updateMatrixWorld(true);
    this.scene.add(this.instance.root);
    this.background.className = 'native-starr-background'; this.foreground.className = 'native-starr-foreground';
    this.renderer.domElement.className = 'native-starr-model'; this.renderer.setClearColor(0, 0);
    this.renderer.setSize(STARR_OPENING_BUILD.modelBounds[2] - STARR_OPENING_BUILD.modelBounds[0], STARR_OPENING_BUILD.modelBounds[3] - STARR_OPENING_BUILD.modelBounds[1], false);
    this.button.className = 'native-starr-input'; this.button.type = 'button'; this.button.setAttribute('aria-label', 'Tap Starr Drop');
    this.host.replaceChildren(this.background, this.renderer.domElement, this.foreground, this.button);
    this.host.dataset.starrState = 'active';
    this.button.addEventListener('click', this.tap, { signal: this.abort.signal });
    window.addEventListener('keydown', key => {
      if (this.disposed || !host.isConnected || !host.closest('dialog')?.open) return;
      if (key.key !== 'Enter' && key.key !== ' ') return;
      key.preventDefault(); key.stopPropagation();
      if (!key.repeat && !this.button.disabled) this.tap();
    }, { signal: this.abort.signal, capture: true });
    this.renderer.domElement.addEventListener('webglcontextlost', event => { event.preventDefault(); this.fail(new Error('The Starr Drop graphics context was lost')); }, { signal: this.abort.signal });
    document.addEventListener('visibilitychange', () => { this.previous = null; }, { signal: this.abort.signal });
    try { this.render(); this.request = requestAnimationFrame(this.tick); }
    catch (error) { this.dispose(); throw error; }
  }

  private requireAssets() { if (!this.assets.starrOpening) throw new Error('Starr opening assets are not prepared'); return this.assets.starrOpening; }
  private template(name: string): NativeState {
    let state = this.templates.get(name);
    if (!state) { state = this.assets.state(this.requireAssets().native, name); this.templates.set(name, state); }
    return { ...state, hidden: new Set(state.hidden) };
  }
  private tap = () => {
    if (this.disposed) return;
    try {
      const event = this.controller.tap(); if (!event) return;
      this.instance.play(event.kind, event.container); this.backgroundBorn = this.elapsed;
      for (const effect of event.effects) this.effects.push({ ...effect, born: this.elapsed });
      event.sounds.forEach(this.sound); this.render();
    } catch (error) { this.fail(error); }
  };

  private state(layer: 'background' | 'foreground') {
    const { native, data } = this.requireAssets(), root = STARR_OPENING_BUILD.root, row = data.containers[this.controller.container];
    const state = this.template(root), clip = native.data.clips[native.data.exports[root]];
    state.frames = openingFrames(native, root, this.elapsed - this.backgroundBorn, clip.labels[row.BackgroundFrameLabel], clip.labels[`${row.BackgroundFrameLabel}_idle`]);
    state.fragments = new Map();
    for (let index = 0; index < clip.children.length; index++) {
      const name = clip.names[index] || `@${index}`, isForeground = name.startsWith('title_') || name === 'vfx_container_foreground';
      if (name === 'star_rare' || name === 'collab_gacha' || (layer === 'foreground' ? !isForeground : isForeground)) state.hidden!.add(`${root}/${name}`);
    }
    if (layer === 'background') { state.hidden!.delete(`${root}/star_rare`); state.fragments.set(`${root}/star_rare`, '<g data-starr-anchor="true"></g>'); }
    const effects = this.effects.filter(effect => effect.layer === layer).map(effect => {
      const childState = this.template(effect.name);
      childState.frames = rewardTimeline(native, effect.name, this.elapsed - effect.born, new Map());
      return native.fragment(effect.name, childState);
    }).join('');
    state.fragments.set(`${root}/vfx_container_${layer}`, effects);
    return state;
  }

  render() {
    if (this.disposed) return;
    const { native } = this.requireAssets(), { width, height } = viewport(), root = STARR_OPENING_BUILD.root;
    const layout = [{ name: root, x: width / 2, y: height / 2 }];
    this.background.innerHTML = native.renderViewport(width, height, layout, this.state('background'));
    this.foreground.innerHTML = native.renderViewport(width, height, layout, this.state('foreground'));
    this.host.dataset.starrContainer = this.controller.container;
    this.host.dataset.starrTaps = String(this.controller.diagnostics.taps);
    this.button.setAttribute('aria-label', this.controller.ready ? 'Open Starr Drop' : 'Tap Starr Drop');
    this.button.disabled = this.controller.diagnostics.opening || this.controller.diagnostics.cooldown > 0;
    this.resizeModel();
  }

  private resizeModel() {
    const matrix = this.background.querySelector<SVGGraphicsElement>('[data-starr-anchor]')?.getScreenCTM();
    if (!matrix || !this.host.isConnected) return;
    const bounds = STARR_OPENING_BUILD.modelBounds, rect = this.host.getBoundingClientRect();
    const scale = Math.hypot(matrix.a, matrix.b);
    if (!(scale > 0) || ![matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].every(Number.isFinite)) throw new Error('Starr opening viewport is unresolved');
    this.renderer.domElement.style.transform = `matrix(${matrix.a},${matrix.b},${matrix.c},${matrix.d},${matrix.e + matrix.a * bounds[0] + matrix.c * bounds[1] - rect.left},${matrix.f + matrix.b * bounds[0] + matrix.d * bounds[1] - rect.top})`;
    const ratio = Math.min(POLICY.maximumPixelRatio, devicePixelRatio * scale);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
  }

  private tick = (now: number) => {
    if (this.disposed) return;
    try {
      if (!document.hidden) {
        const delta = this.previous === null ? 0 : Math.min(POLICY.maximumDelta, (now - this.previous) / POLICY.milliseconds);
        this.elapsed += delta; this.controller.update(delta); this.instance.update(delta);
        const { native, data } = this.requireAssets();
        for (let index = this.effects.length - 1; index >= 0; index--) {
          const effect = this.effects[index], clip = native.data.clips[native.data.exports[effect.name]];
          if (this.elapsed - effect.born >= clip.frames.length / clip.fps) this.effects.splice(index, 1);
        }
        const sample = Math.floor(this.elapsed * POLICY.sampleRate);
        if (sample !== this.sampled) { this.sampled = sample; this.render(); }
        this.instance.renderFace(this.renderer); this.renderer.render(this.scene, this.camera);
        if (this.controller.diagnostics.opening && this.instance.diagnostics.frame >= Number(data.containers[this.controller.container].Open3DAnimEnd) && this.controller.finish()) {
          this.host.dataset.starrState = 'completed'; this.complete();
        }
      }
      this.previous = document.hidden ? null : now;
      if (!this.disposed && !this.controller.diagnostics.completed) this.request = requestAnimationFrame(this.tick);
    } catch (error) { this.fail(error); }
  };
  private fail(error: unknown) {
    const message = error instanceof Error ? error : new Error(String(error));
    this.dispose(); this.failure(message);
  }
  focus() { this.button.focus({ preventScroll: true }); }
  get diagnostics() { return { ...this.controller.diagnostics, model: this.instance.diagnostics, effects: this.effects.length, elapsed: this.elapsed, disposed: this.disposed }; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; cancelAnimationFrame(this.request); this.abort.abort(); this.instance.dispose(); this.scene.clear(); this.renderer.dispose(); this.host.replaceChildren();
  }
}
