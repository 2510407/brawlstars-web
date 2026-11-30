import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { BufferAttribute, BufferGeometry, Mesh, MeshToonMaterial, Texture, Vector4, type AnimationAction, type Color } from 'three';
import { CombatGraphLibrary, type CombatGraph } from '../../../src/render/combat/combat-clip';
import { NativeFaceInstance, prepareFaceGraph, type FaceActorData, type FaceAnimationState } from '../../../src/render/actors/native-faces';

const GRAPH = JSON.parse(readFileSync(new URL('../../../public/assets/faces/native/actors/shelly.json', import.meta.url), 'utf8')) as CombatGraph;
const ACTOR = JSON.parse(readFileSync(new URL('../../../public/assets/faces/native-manifest.json', import.meta.url), 'utf8')).actors.shelly as FaceActorData;
const TEXTURES = GRAPH.textures.map(entry => {
  const texture = new Texture({ data: new Uint8Array(4), width: 1, height: 1 });
  texture.name = entry.path;
  return texture;
});
const LIBRARY = new CombatGraphLibrary(prepareFaceGraph(GRAPH), TEXTURES);
after(() => { LIBRARY.dispose(); for (const texture of TEXTURES) texture.dispose(); });

function action(weight: number): AnimationAction {
  return { enabled: true, isScheduled: () => true, getEffectiveWeight: () => weight } as unknown as AnimationAction;
}

function fixture(initial = 'idle', initialTime = 0) {
  let current = initial, time = initialTime;
  let idleWeight = 1, winWeight = 0;
  const idleAction = { enabled: true, isScheduled: () => true, getEffectiveWeight: () => idleWeight } as unknown as AnimationAction;
  const winAction = { enabled: true, isScheduled: () => true, getEffectiveWeight: () => winWeight } as unknown as AnimationAction;
  const actions = new Map<string, AnimationAction>([['idle', idleAction], ['win', winAction], ['intro', action(0)]]);
  const animation = (): FaceAnimationState => ({ current, time, actions });
  const data: FaceActorData = { ...ACTOR, bindings: { ...ACTOR.bindings } };
  const instance = new NativeFaceInstance('shelly', data, LIBRARY, animation, () => {});
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0]), 2));
  const material = new MeshToonMaterial();
  material.userData.SC_shader = { constants: ['STENCIL'] };
  instance.attach(new Mesh(geometry, material));

  const state = { target: null as unknown, color: 0, alpha: 1, viewport: new Vector4(), scissor: new Vector4(), scissorTest: true, autoClear: true };
  const renderer = {
    autoClear: true,
    getRenderTarget: () => state.target,
    getClearColor: (out: Color) => out.setHex(state.color), getClearAlpha: () => state.alpha,
    getViewport: (out: Vector4) => out.copy(state.viewport), getScissor: (out: Vector4) => out.copy(state.scissor), getScissorTest: () => state.scissorTest,
    setRenderTarget: (value: unknown) => { state.target = value; }, setViewport: (value: Vector4) => { state.viewport.copy(value); },
    setScissor: (value: Vector4) => { state.scissor.copy(value); }, setScissorTest: (value: boolean) => { state.scissorTest = value; },
    setClearColor: (value: number | Color, alpha = 1) => { state.color = typeof value === 'number' ? value : value.getHex(); state.alpha = alpha; },
    clear: () => {}, render: () => {},
  };
  return { instance, renderer, actions, dispose: () => { instance.dispose(); geometry.dispose(); material.dispose(); }, setCurrent: (value: string) => { current = value; }, setTime: (value: number) => { time = value; }, setWeights: (idle: number, win: number) => { idleWeight = idle; winWeight = win; } };
}

test('same clock does not rerender or serialize lastParts after the first render', () => {
  const { instance, renderer, setTime, dispose } = fixture();
  const original = JSON.stringify;
  let lastPartsSerializations = 0;
  try {
    instance.render(renderer as never);
    const renders = instance.diagnostics.renders;
    const parts = (instance as unknown as { clip: { lastParts: unknown[] } }).clip.lastParts;
    JSON.stringify = function(value: unknown, replacer?: ((this: unknown, key: string, value: unknown) => unknown) | (number | string)[] | null, space?: string | number) {
      if (value === parts) lastPartsSerializations++;
      return original.call(JSON, value, replacer as never, space);
    } as typeof JSON.stringify;
    instance.render(renderer as never);
    setTime(.001); instance.render(renderer as never);
    assert.equal(instance.diagnostics.renders, renders, 'second same-clock render must not redraw the target');
    assert.equal(lastPartsSerializations, 0, 'same-clock refresh must not serialize lastParts');
  } finally {
    JSON.stringify = original;
    dispose();
  }
});

test('weight and logical alias changes at the same clock select the new source binding', () => {
  const { instance, renderer, setCurrent, setWeights, dispose } = fixture();
  try {
    instance.render(renderer as never);
    const before = instance.diagnostics.renders;
    setWeights(0.25, 0.75); setCurrent('win');
    instance.render(renderer as never);
    assert.equal(instance.diagnostics.action, 'win');
    assert.equal(instance.diagnostics.reference, ACTOR.bindings.win.reference);
    assert.ok(instance.diagnostics.renders > before, 'alias change redraws even when the clock is unchanged');
    setWeights(.9, .1); instance.render(renderer as never);
    assert.equal(instance.diagnostics.action, 'idle', 'live weights are still read while current action and clock stay unchanged');
  } finally { dispose(); }
});

test('Shelly nested eye animation advances beneath its single-frame face root; frozen source binding holds', () => {
  const { instance, renderer, setTime, dispose } = fixture('idle', 0);
  try {
    instance.render(renderer as never);
    const source = instance as unknown as { clip: { lastParts: unknown[] } };
    const opening = JSON.stringify(source.clip.lastParts);
    setTime(3.7); instance.render(renderer as never);
    const blinkSample = JSON.stringify(source.clip.lastParts);
    assert.notEqual(blinkSample, opening, 'nested source animation should change while rootFrame remains 0');
    assert.equal(instance.diagnostics.rootFrame, 0);
  } finally { dispose(); }

  const frozenActor = { ...ACTOR, bindings: { ...ACTOR.bindings, idle: { ...ACTOR.bindings.intro } } };
  let frozenTime = 0;
  const frozen = new NativeFaceInstance('shelly-frozen', frozenActor, LIBRARY, () => ({ current: 'idle', time: frozenTime, actions: new Map([['idle', action(1)]]) }), () => {});
  const geometry = new BufferGeometry(); geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0]), 2));
  const material = new MeshToonMaterial(); material.userData.SC_shader = { constants: ['STENCIL'] };
  frozen.attach(new Mesh(geometry, material));
  const frozenRenderer = renderer;
  try {
    frozen.render(frozenRenderer as never);
    const frozenParts = JSON.stringify((frozen as unknown as { clip: { lastParts: unknown[] } }).clip.lastParts);
    frozenTime = 4;
    frozen.render(frozenRenderer as never);
    assert.equal(JSON.stringify((frozen as unknown as { clip: { lastParts: unknown[] } }).clip.lastParts), frozenParts);
    assert.equal(frozen.diagnostics.frozen, true);
  } finally { frozen.dispose(); geometry.dispose(); material.dispose(); }
});
