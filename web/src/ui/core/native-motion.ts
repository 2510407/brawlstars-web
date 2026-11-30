import type { NativeData } from './native';

const PLAYBACK = { milliseconds: 1000, selector: '[data-native-motion]' } as const;
export interface NativeLoop { first?: number; last?: number; bake?: boolean; once?: boolean; reconcileChildren?: boolean }
interface Sample { transform: string; color: number; visible?: boolean }
export interface MotionTrack { key: string; fps: number; samples: Sample[]; once?: boolean; childIndex?: number }
const tracks = new Map<string, MotionTrack>();
const cache = new WeakMap<NativeData, Map<string, MotionTrack[]>>();
let sequence = 0;
const frameTracks = new Map<string, MotionTrack>();

export function nativeMotionFrame(track: Pick<MotionTrack, 'fps' | 'samples' | 'once'>, elapsed: number, reduced = false) {
  if (!Number.isFinite(elapsed) || elapsed < 0 || !Number.isFinite(track.fps) || track.fps <= 0 || !track.samples.length) throw new Error('Invalid native motion clock');
  if (reduced) return track.once ? track.samples.length - 1 : 0;
  const frame = Math.floor(elapsed * track.fps / PLAYBACK.milliseconds);
  if (!Number.isFinite(frame)) throw new Error('Invalid native motion clock');
  return track.once ? Math.min(track.samples.length - 1, frame) : frame % track.samples.length;
}

export function nativeVisibilityTrack(count: number, fps: number, frame: number | readonly number[], once = false) {
  const frames = typeof frame === 'number' ? [frame] : [...new Set(frame)].sort((a, b) => a - b);
  if (!Number.isInteger(count) || count < 1 || !Number.isFinite(fps) || fps <= 0 || !frames.length || frames.some(value => !Number.isInteger(value) || value < 0 || value >= count)) throw new Error('Invalid native visibility track');
  const key = `${count}:${fps}:${frames.join(',')}:${Number(once)}`;
  if (!frameTracks.has(key)) {
    const visible = new Set(frames);
    const track = { key: `motion-${sequence++}`, fps, once, samples: Array.from({ length: count }, (_, index) => ({ transform: '', color: 0, visible: visible.has(index) })) };
    frameTracks.set(key, track); tracks.set(track.key, track);
  }
  return frameTracks.get(key)!;
}

export function compileNativeLoop(data: NativeData, id: number, loop: NativeLoop): MotionTrack[] {
  const key = `${id}:${loop.first ?? 0}:${loop.last ?? ''}:${Number(loop.once === true)}:${Number(loop.reconcileChildren === true)}`;
  let source = cache.get(data);
  if (!source) { source = new Map(); cache.set(data, source); }
  if (source.has(key)) return source.get(key)!;
  const clip = data.clips[id];
  if (!clip) throw new Error(`Native animation clip is missing: ${id}`);
  const first = loop.first ?? 0, last = loop.last ?? clip.frames.length - 1;
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last <= first || last >= clip.frames.length || !Number.isFinite(clip.fps) || clip.fps <= 0) throw new Error(`Invalid native animation interval: ${id} [${first}, ${last}]`);
  const frames = clip.frames.slice(first, last + 1), order = frames[0].map(element => element[0]);
  const stableOrder = (sourceFrames: typeof frames) => {
    const children = [...new Set(sourceFrames.flatMap(frame => frame.map(element => element[0])))];
    const edges = new Map(children.map(child => [child, new Set<number>()]));
    for (const frame of sourceFrames) {
      if (new Set(frame.map(element => element[0])).size !== frame.length) throw new Error(`Native animation repeats a display-list child: ${id}`);
      for (let i = 0; i < frame.length; i++) for (let j = i + 1; j < frame.length; j++) edges.get(frame[i][0])!.add(frame[j][0]);
    }
    const incoming = new Map(children.map(child => [child, 0]));
    for (const after of edges.values()) for (const child of after) incoming.set(child, incoming.get(child)! + 1);
    const ready = children.filter(child => incoming.get(child) === 0).sort((a, b) => a - b), result: number[] = [];
    while (ready.length) {
      const child = ready.shift()!; result.push(child);
      for (const next of edges.get(child)!) {
        incoming.set(next, incoming.get(next)! - 1);
        if (incoming.get(next) === 0) { ready.push(next); ready.sort((a, b) => a - b); }
      }
    }
    if (result.length !== children.length) throw new Error(`Native animation has conflicting display-list order: ${id}`);
    return result;
  };
  const changed = frames.some(frame => frame.length !== order.length || frame.some((element, index) => element[0] !== order[index]));
  if (changed && !loop.reconcileChildren) throw new Error(`Native animation changes its display list: ${id}`);
  const childOrder = changed ? stableOrder(frames) : order;
  const result = childOrder.map((child, index) => {
    if (data.modifiers[clip.children[child]] !== undefined || data.clips[clip.children[child]]?.scalingGrid) throw new Error(`Native animation requires mask/nine-slice timeline support: ${id}/${child}`);
    const samples = frames.map(frame => {
      const entry = changed ? frame.find(element => element[0] === child) : frame[index];
      if (!entry) return { transform: '', color: 0, visible: false };
      const [, matrix, color] = entry;
      if (!data.matrices[matrix]?.every(Number.isFinite) || !data.colors[color]?.every(Number.isFinite)) throw new Error(`Native animation transform is unresolved: ${id}/${child}`);
      return { transform: `matrix(${data.matrices[matrix].join(' ')})`, color, ...(changed ? { visible: true } : {}) };
    });
    const track = { key: `motion-${sequence++}`, fps: clip.fps, once: loop.once === true, samples, ...(changed || loop.reconcileChildren ? { childIndex: child } : {}) };
    tracks.set(track.key, track);
    return track;
  });
  source.set(key, result);
  return result;
}

export class NativeMotionPlayer {
  private nodes: { node: Element; track: MotionTrack; prefix: string; transform: string | null; color: number | null; visible: boolean | null }[] = [];
  private visibleNodes: typeof this.nodes = [];
  private readonly completed = new Set<MotionTrack>();
  private readonly pendingOnce = new Set<MotionTrack>();
  private readonly samples = new Map<MotionTrack, Sample>();
  private readonly observer: MutationObserver;
  private readonly abort = new AbortController();
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private request = 0;
  private elapsed = 0;
  private previous: number | null = null;
  private disposed = false;
  private suspended = false;
  private visibleScope: Element | null = null;
  private hasLoop = false;

  constructor(private readonly root: Element, private readonly isolated = false) {
    if (isolated) root.setAttribute('data-native-motion-root', '');
    this.observer = new MutationObserver(records => {
      if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && (node.matches(PLAYBACK.selector) || node.querySelector(PLAYBACK.selector))))) this.reconcile();
    });
    this.observer.observe(root, { childList: true, subtree: true });
    document.addEventListener('visibilitychange', () => this.schedule(), { signal: this.abort.signal });
    this.reduced.addEventListener('change', () => this.schedule(), { signal: this.abort.signal });
    this.reconcile();
  }

  private rebuildVisibleNodes() {
    const scope = this.visibleScope;
    this.visibleNodes = scope ? this.nodes.filter(entry => scope.contains(entry.node)) : this.nodes;
  }

  private reconcile() {
    const previous = new Map(this.nodes.map(entry => [entry.node, entry]));
    this.nodes = [...this.root.querySelectorAll(PLAYBACK.selector)].filter(node => {
      const owner = node.closest('[data-native-motion-root]');
      return !owner || owner === this.root;
    }).map(node => {
      const track = tracks.get(node.getAttribute('data-native-motion')!);
      if (!track) throw new Error('Native animation track is missing');
      return previous.get(node) ?? { node, track, prefix: node.getAttribute('data-native-motion-prefix')!, transform: null, color: null, visible: null };
    });
    this.pendingOnce.clear(); this.hasLoop = false;
    for (const { track } of this.nodes) {
      if (track.once) {
        if (!this.completed.has(track)) this.pendingOnce.add(track);
      } else this.hasLoop = true;
    }
    this.rebuildVisibleNodes(); this.apply(); this.schedule();
  }

  private apply() {
    this.samples.clear();
    for (const entry of this.visibleNodes) {
      let sample = this.samples.get(entry.track);
      if (!sample) {
        const frame = this.completed.has(entry.track) ? entry.track.samples.length - 1 : nativeMotionFrame(entry.track, this.elapsed, this.reduced.matches);
        if (entry.track.once && frame === entry.track.samples.length - 1) this.completed.add(entry.track);
        sample = entry.track.samples[frame]; this.samples.set(entry.track, sample);
      }
      if (sample.visible !== false) {
        if (sample.transform && entry.transform !== sample.transform) { entry.node.setAttribute('transform', sample.transform); entry.transform = sample.transform; }
        if (entry.color !== sample.color) {
          if (sample.color) entry.node.setAttribute('filter', `url(#${entry.prefix}color-${sample.color})`);
          else entry.node.removeAttribute('filter');
          entry.color = sample.color;
        }
      }
      if (sample.visible !== undefined) {
        if (entry.visible !== sample.visible) (entry.node as SVGElement).style.display = sample.visible ? '' : 'none';
        entry.visible = sample.visible;
      }
    }
  }

  private schedule() {
    for (const track of this.pendingOnce) {
      if (nativeMotionFrame(track, this.elapsed, this.reduced.matches) === track.samples.length - 1) {
        this.completed.add(track);
        this.pendingOnce.delete(track);
      }
    }
    const unfinished = this.hasLoop || this.pendingOnce.size > 0;
    if (this.disposed || this.suspended || !unfinished || document.hidden || this.reduced.matches) {
      cancelAnimationFrame(this.request); this.request = 0; this.previous = null; this.apply();
    } else if (!this.request) this.request = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.request = 0;
    if (this.disposed || this.suspended || !this.nodes.length || document.hidden || this.reduced.matches) { this.previous = null; this.apply(); return; }
    if (this.previous !== null) this.elapsed += now - this.previous;
    this.previous = now; this.apply();
    this.schedule();
  };

  get diagnostics() { return { bindings: this.nodes.length, running: !!this.request, elapsed: this.elapsed, reduced: this.reduced.matches }; }
  setVisibleScope(scope: Element | null) {
    if (scope !== this.visibleScope) { this.visibleScope = scope; this.rebuildVisibleNodes(); this.apply(); this.schedule(); }
  }
  setPaused(paused: boolean) { if (paused !== this.suspended) { this.suspended = paused; this.schedule(); } }
  dispose() { this.disposed = true; cancelAnimationFrame(this.request); this.request = 0; this.observer.disconnect(); this.abort.abort(); this.nodes = []; this.visibleNodes = []; this.pendingOnce.clear(); this.hasLoop = false; this.samples.clear(); this.completed.clear(); if (this.isolated) this.root.removeAttribute('data-native-motion-root'); }
}
