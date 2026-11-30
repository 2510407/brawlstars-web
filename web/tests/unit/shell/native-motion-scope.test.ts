import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileNativeLoop, NativeMotionPlayer } from '../../../src/ui/core/native-motion';
import type { NativeData } from '../../../src/ui/core/native';

class FakeElement extends EventTarget {
  readonly attributes = new Map<string, string>();
  readonly style = { display: '' };
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  writes = 0;
  containsCalls = 0;
  matches(selector: string) { return selector === '[data-native-motion]' && this.attributes.has('data-native-motion'); }
  closest(selector: string): FakeElement | null {
    for (let node: FakeElement | null = this; node; node = node.parent) if (node.attributes.has(selector.slice(1, -1))) return node;
    return null;
  }
  contains(other: Node): boolean {
    this.containsCalls++;
    for (let node: FakeElement | null = other as unknown as FakeElement; node; node = node.parent) if (node === this) return true;
    return false;
  }
  querySelector(selector: string): FakeElement | null { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector: string): FakeElement[] { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  append(child: FakeElement) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = this; this.children.push(child);
  }
  setAttribute(name: string, value: string) { this.writes++; this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.writes++; this.attributes.delete(name); }
}
class FakeObserver {
  disconnected = false;
  constructor(readonly callback: MutationCallback) {}
  observe() {}
  disconnect() { this.disconnected = true; }
}
class FakeMedia extends EventTarget { matches = false; }

const state = { callbacks: new Map<number, FrameRequestCallback>(), cancelled: [] as number[], next: 1, document: new EventTarget() as EventTarget & { hidden: boolean }, media: new FakeMedia(), observers: [] as FakeObserver[] };
const original = { Element: globalThis.Element, SVGElement: globalThis.SVGElement, MutationObserver: globalThis.MutationObserver, requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame, matchMedia: globalThis.matchMedia, document: globalThis.document };

function installFakes() {
  Object.assign(globalThis, {
    Element: FakeElement, SVGElement: FakeElement,
    MutationObserver: class extends FakeObserver { constructor(callback: MutationCallback) { super(callback); state.observers.push(this); } },
    requestAnimationFrame: (callback: FrameRequestCallback) => { const id = state.next++; state.callbacks.set(id, callback); return id; },
    cancelAnimationFrame: (id: number) => { state.cancelled.push(id); state.callbacks.delete(id); },
    matchMedia: () => state.media,
    document: state.document,
  });
}
function restoreFakes() { Object.assign(globalThis, original); }
function resetFakes() { state.callbacks.clear(); state.cancelled.length = 0; state.observers.length = 0; state.next = 1; state.document.hidden = false; state.media.matches = false; }
function step(timestamp: number) {
  const pending = [...state.callbacks.values()];
  state.callbacks.clear();
  for (const callback of pending) callback(timestamp);
}
function node(track: string) { const element = new FakeElement(); element.setAttribute('data-native-motion', track); element.setAttribute('data-native-motion-prefix', 'fixture-'); element.writes = 0; return element; }
function fixture() {
  const data = {
    clips: [{ fps: 10, frames: [[[0, 0, 0]], [[0, 1, 0]], [[0, 2, 0]], [[0, 3, 0]]], children: [0] }],
    matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 1, 0], [1, 0, 0, 1, 2, 0], [1, 0, 0, 1, 3, 0]],
    colors: [[0]], modifiers: {},
  } as unknown as NativeData;
  const track = compileNativeLoop(data, 0, {})[0];
  const root = new FakeElement(), scope = new FakeElement(), animated = node(track.key), other = node(track.key);
  root.append(scope); scope.append(animated); root.append(other);
  return { root, scope, animated, other, track };
}

test('visible scope suppresses covered DOM writes while the shared clock advances and rejoins its phase', () => {
  resetFakes(); installFakes();
  try {
    const { root, scope, animated, other, track } = fixture(), player = new NativeMotionPlayer(root as unknown as Element);
    assert.equal(animated.getAttribute('transform'), track.samples[0].transform);
    assert.equal(state.callbacks.size, 1);
    step(0); step(100);
    assert.equal(animated.getAttribute('transform'), track.samples[1].transform);
    player.setVisibleScope(other as unknown as Element);
    const writesWhileCovered = animated.writes;
    step(200);
    assert.equal(animated.writes, writesWhileCovered);
    assert.equal(player.diagnostics.elapsed, 200);
    player.setVisibleScope(scope as unknown as Element);
    assert.equal(animated.getAttribute('transform'), track.samples[2].transform);
    player.dispose();
  } finally { restoreFakes(); }
});

test('reconcile and scope changes rebuild visible bindings; apply reuses and clears its sample map', () => {
  resetFakes(); installFakes();
  try {
    const { root, scope, animated, other } = fixture(), player = new NativeMotionPlayer(root as unknown as Element);
    const internal = player as unknown as { visibleNodes: unknown[]; samples: Map<unknown, unknown> };
    const sampleMap = internal.samples;
    player.setVisibleScope(scope as unknown as Element);
    assert.equal(internal.visibleNodes.length, 1);
    assert.equal(internal.samples, sampleMap);
    assert.equal(internal.samples.size, 1);
    const containsAtBoundary = scope.containsCalls;
    step(0); step(16);
    assert.equal(scope.containsCalls, containsAtBoundary, 'frame sampling does not revisit covered membership');

    const added = node(animated.getAttribute('data-native-motion')!);
    scope.append(added);
    state.observers[0].callback([{ addedNodes: [added as unknown as Node], removedNodes: [] } as unknown as MutationRecord], state.observers[0] as unknown as MutationObserver);
    assert.equal(internal.visibleNodes.length, 2);
    assert.equal(internal.samples, sampleMap);

    const coveredTransform = animated.getAttribute('transform'), writesWhileCovered = animated.writes;
    player.setVisibleScope(other as unknown as Element);
    assert.equal(internal.visibleNodes.length, 1);
    assert.equal(internal.samples, sampleMap);
    assert.equal(animated.getAttribute('transform'), coveredTransform);
    assert.equal(animated.writes, writesWhileCovered);
    player.dispose();
  } finally { restoreFakes(); }
});

test('moving a binding across the visible scope rebuilds membership without restarting its phase', () => {
  resetFakes(); installFakes();
  try {
    const { root, scope, animated, track } = fixture(), player = new NativeMotionPlayer(root as unknown as Element);
    player.setVisibleScope(scope as unknown as Element); step(0);
    const notify = () => state.observers[0].callback([{ addedNodes: [animated], removedNodes: [animated] } as unknown as MutationRecord], state.observers[0] as unknown as MutationObserver);
    root.append(animated); notify();
    const coveredWrites = animated.writes;
    step(200);
    assert.equal(animated.writes, coveredWrites);
    scope.append(animated); notify();
    assert.equal(animated.getAttribute('transform'), track.samples[2].transform);
    step(300);
    assert.equal(animated.getAttribute('transform'), track.samples[3].transform);
    player.dispose();
  } finally { restoreFakes(); }
});

test('once tracks stop after their final sample and reduced motion completes them immediately', () => {
  resetFakes(); installFakes();
  try {
    const data = {
      clips: [{ fps: 10, frames: [[[0, 0, 0]], [[0, 1, 0]], [[0, 2, 0]], [[0, 3, 0]]], children: [0] }],
      matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 1, 0], [1, 0, 0, 1, 2, 0], [1, 0, 0, 1, 3, 0]],
      colors: [[0]], modifiers: {},
    } as unknown as NativeData;
    const track = compileNativeLoop(data, 0, { once: true })[0];
    const root = new FakeElement(), animated = node(track.key); root.append(animated);
    const player = new NativeMotionPlayer(root as unknown as Element);
    step(0); step(300);
    assert.equal(animated.getAttribute('transform'), track.samples[3].transform);
    assert.equal(state.callbacks.size, 0);
    player.dispose();

    resetFakes();
    state.media.matches = true;
    const reducedRoot = new FakeElement(), reducedNode = node(track.key); reducedRoot.append(reducedNode);
    const reducedPlayer = new NativeMotionPlayer(reducedRoot as unknown as Element);
    assert.equal(reducedNode.getAttribute('transform'), track.samples[3].transform);
    assert.equal(state.callbacks.size, 0);
    reducedPlayer.dispose();
  } finally { restoreFakes(); }
});

test('covered once track completes from the shared clock and reveals its final frame without covered writes', () => {
  resetFakes(); installFakes();
  let player: NativeMotionPlayer | undefined;
  try {
    const data = {
      clips: [{ fps: 10, frames: [[[0, 0, 0]], [[0, 1, 0]], [[0, 2, 0]], [[0, 3, 0]]], children: [0] }],
      matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 1, 0], [1, 0, 0, 1, 2, 0], [1, 0, 0, 1, 3, 0]],
      colors: [[0]], modifiers: {},
    } as unknown as NativeData;
    const track = compileNativeLoop(data, 0, { once: true })[0];
    const root = new FakeElement(), coveredScope = new FakeElement(), animated = node(track.key), duplicate = node(track.key);
    root.append(coveredScope); root.append(animated); root.append(duplicate);
    player = new NativeMotionPlayer(root as unknown as Element);
    player.setVisibleScope(coveredScope as unknown as Element);
    const writesWhileCovered = animated.writes;
    const duplicateWritesWhileCovered = duplicate.writes;
    step(0); step(100); step(200); step(300);
    assert.equal(animated.writes, writesWhileCovered);
    assert.equal(duplicate.writes, duplicateWritesWhileCovered);
    assert.equal(player.diagnostics.elapsed, 300);
    assert.equal(player.diagnostics.running, false);
    assert.equal(state.callbacks.size, 0);

    player.setVisibleScope(null);
    assert.equal(animated.getAttribute('transform'), track.samples[3].transform);
    assert.equal(duplicate.getAttribute('transform'), track.samples[3].transform);
    assert.equal(player.diagnostics.running, false);
    assert.equal(state.callbacks.size, 0);
  } finally { player?.dispose(); restoreFakes(); }
});

test('repeated scheduling does not traverse loop bindings', () => {
  resetFakes(); installFakes();
  let player: NativeMotionPlayer | undefined;
  try {
    const track = fixture().track, root = new FakeElement();
    for (let index = 0; index < 80; index++) root.append(node(track.key));
    player = new NativeMotionPlayer(root as unknown as Element);
    const internal = player as unknown as { nodes: object[]; schedule(): void };
    let traversals = 0;
    const bindings = internal.nodes;
    internal.nodes = new Proxy(bindings, {
      get(target, property, receiver) {
        if (property === Symbol.iterator || property === 'some') traversals++;
        return Reflect.get(target, property, receiver);
      },
    });

    internal.schedule(); internal.schedule(); internal.schedule();
    assert.equal(traversals, 0, 'scheduling does not walk the bound loop nodes');
    assert.equal(player.diagnostics.bindings, 80);
    assert.equal(state.callbacks.size, 1);
  } finally { player?.dispose(); restoreFakes(); }
});

test('removing and adding loop bindings invalidates the scheduling cache without restarting the clock', () => {
  resetFakes(); installFakes();
  let player: NativeMotionPlayer | undefined;
  try {
    const { root, track } = fixture();
    player = new NativeMotionPlayer(root as unknown as Element);
    step(0); step(100);
    const removed = [...root.children], detached = new FakeElement();
    for (const child of removed) detached.append(child);
    const notify = (addedNodes: FakeElement[], removedNodes: FakeElement[]) => state.observers[0].callback(
      [{ addedNodes, removedNodes } as unknown as MutationRecord], state.observers[0] as unknown as MutationObserver);
    notify([], removed);
    assert.equal(player.diagnostics.bindings, 0);
    assert.equal(state.callbacks.size, 0);
    const added = node(track.key); root.append(added); notify([added], []);
    assert.equal(added.getAttribute('transform'), track.samples[1].transform);
    assert.equal(state.callbacks.size, 1);
    step(1000);
    assert.equal(player.diagnostics.elapsed, 100, 'the stopped interval is not added');
  } finally { player?.dispose(); restoreFakes(); }
});

test('covered once tracks finish independently at their own final samples', () => {
  resetFakes(); installFakes();
  let player: NativeMotionPlayer | undefined;
  try {
    const frames = [[[0, 0, 0]], [[0, 1, 0]], [[0, 2, 0]], [[0, 3, 0]]];
    const data = { clips: [{ fps: 10, frames, children: [0] }, { fps: 5, frames, children: [0] }],
      matrices: [0, 1, 2, 3].map(x => [1, 0, 0, 1, x, 0]), colors: [[0]], modifiers: {} } as unknown as NativeData;
    const fast = compileNativeLoop(data, 0, { once: true })[0], slow = compileNativeLoop(data, 1, { once: true })[0];
    const root = new FakeElement(), emptyScope = new FakeElement(), a = node(fast.key), b = node(slow.key);
    root.append(emptyScope); root.append(a); root.append(b);
    player = new NativeMotionPlayer(root as unknown as Element);
    player.setVisibleScope(emptyScope as unknown as Element);
    const writes = [a.writes, b.writes];
    step(0); step(300);
    assert.equal(player.diagnostics.running, true, 'the slower covered track is unfinished');
    step(600);
    assert.equal(player.diagnostics.running, false);
    assert.deepEqual([a.writes, b.writes], writes);
    player.setVisibleScope(null);
    assert.equal(a.getAttribute('transform'), fast.samples[3].transform);
    assert.equal(b.getAttribute('transform'), slow.samples[3].transform);
    assert.equal(state.callbacks.size, 0);
  } finally { player?.dispose(); restoreFakes(); }
});

test('document hidden, pause and reduced motion stop frame requests; resume and reduced motion keep policy', () => {
  resetFakes(); installFakes();
  try {
    const { root, animated, track } = fixture(), player = new NativeMotionPlayer(root as unknown as Element);
    state.document.hidden = true;
    state.document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(state.callbacks.size, 0);
    state.document.hidden = false;
    state.document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(state.callbacks.size, 1);
    step(1000);
    assert.equal(player.diagnostics.elapsed, 0);
    assert.equal(animated.getAttribute('transform'), track.samples[0].transform);
    step(1100);
    assert.equal(player.diagnostics.elapsed, 100);
    assert.equal(animated.getAttribute('transform'), track.samples[1].transform);
    player.setPaused(true); assert.equal(state.callbacks.size, 0);
    player.setPaused(false); assert.equal(state.callbacks.size, 1);
    state.media.matches = true;
    state.media.dispatchEvent(new Event('change'));
    assert.equal(state.callbacks.size, 0);
    assert.equal(animated.getAttribute('transform'), track.samples[0].transform);
    state.media.matches = false;
    state.media.dispatchEvent(new Event('change'));
    assert.equal(state.callbacks.size, 1);
    player.dispose();
  } finally { restoreFakes(); }
});

test('isolated scopes exclude nested ownership, and dispose cancels the outstanding RAF', () => {
  resetFakes(); installFakes();
  try {
    const { track } = fixture(), outer = new FakeElement(), innerRoot = new FakeElement(), innerNode = node(track.key);
    innerRoot.setAttribute('data-native-motion-root', '');
    outer.append(innerRoot); innerRoot.append(innerNode);
    const outerPlayer = new NativeMotionPlayer(outer as unknown as Element, true);
    assert.equal(innerNode.getAttribute('transform'), null);
    assert.equal(state.callbacks.size, 0);
    const innerPlayer = new NativeMotionPlayer(innerRoot as unknown as Element, true);
    assert.equal(innerNode.getAttribute('transform'), track.samples[0].transform);
    assert.equal(state.callbacks.size, 1);
    const requestId = [...state.callbacks.keys()][0];
    innerPlayer.dispose();
    assert.equal(state.callbacks.size, 0);
    assert.ok(state.cancelled.includes(requestId));
    assert.equal(innerRoot.getAttribute('data-native-motion-root'), null);
    outerPlayer.dispose();
  } finally { restoreFakes(); }
});


test('stable display lists retain child identities when reconciliation is requested', () => {
  const data = {
    clips: [{ fps: 30, frames: [[[0, 0, 0]], [[0, 1, 0]]], children: [1] }],
    matrices: [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 1, 0]], colors: [[0]], modifiers: {},
  } as unknown as NativeData;
  const tracks = compileNativeLoop(data, 0, { reconcileChildren: true });
  assert.equal(tracks.length, 1); assert.equal(tracks[0].childIndex, 0);
});
