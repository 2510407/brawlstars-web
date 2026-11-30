import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ModelLibrary } from '../../../src/render/actors/models';
import type { GameData } from '../../../src/game/core/types';
import type { NativeAnimationManifest } from '../../../src/render/actors/native-animation';
import type { PresentationManifest } from '../../../src/render/actors/presentation';

const read = <T>(path: string) => JSON.parse(readFileSync(new URL(`../public/assets/${path}`, new URL("../../", import.meta.url)), 'utf8')) as T;
const data = read<GameData>('game-data.json');
const animation = read<NativeAnimationManifest>('animation-intervals.json');
const presentation = read<PresentationManifest>('presentation-actors.json');

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function setup(options: { animations?: NativeAnimationManifest; presentation?: PresentationManifest; failedUrl?: string } = {}) {
  const library = new ModelLibrary();
  const calls: string[] = [];
  const gates = Object.fromEntries(['faces', 'materials', 'environment'].map(name => [name, deferred<void>()]));
  for (const [name, property] of [['faces', 'faces'], ['materials', 'materials'], ['environment', 'environmentMaterials']] as const) {
    Object.defineProperty(library, property, { value: {
      load: () => { calls.push(name); return gates[name].promise; },
      require: () => {}, dispose: () => {},
    } });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input); calls.push(url);
    if (url === options.failedUrl) return { ok: false, status: 503 } as Response;
    const gate = deferred<Response>();
    fetchGates.set(url, gate);
    return gate.promise;
  }) as typeof fetch;
  const fetchGates = new Map<string, ReturnType<typeof deferred<Response>>>();
  const ensured: string[][] = [];
  library.ensure = async (ids: string[]) => { ensured.push(ids); };
  return {
    library, calls, gates, fetchGates, ensured,
    restore: () => { globalThis.fetch = originalFetch; },
    releaseManifests: () => {
      for (const [url, gate] of fetchGates) {
        const body = url.endsWith('animation-intervals.json') ? (options.animations ?? animation) : (options.presentation ?? presentation);
        gate.resolve({ ok: true, json: async () => body } as Response);
      }
    },
    releaseLibraries: () => { gates.faces.resolve(); gates.materials.resolve(); gates.environment.resolve(); },
  };
}

test('startup requests all independent manifests together and waits for every prerequisite before selected model ensure', async () => {
  const state = setup();
  try {
    const loading = state.library.load(data, () => {}, 'shelly');
    assert.deepEqual(state.calls, [
      '/assets/animation-intervals.json', 'faces', 'materials', 'environment', '/assets/presentation-actors.json',
    ]);
    state.releaseManifests();
    await Promise.resolve();
    assert.deepEqual(state.ensured, [], 'model loading must wait for the face/material/environment libraries');
    state.gates.faces.resolve();
    await Promise.resolve();
    assert.deepEqual(state.ensured, [], 'model loading must wait for every library');
    state.gates.materials.resolve(); state.gates.environment.resolve();
    await loading;
    assert.deepEqual(state.ensured, [['shelly']], 'startup requests only the selected model');
  } finally { state.restore(); }
});

test('a failed manifest rejects startup and never starts selected model acquisition', async () => {
  const state = setup({ failedUrl: '/assets/presentation-actors.json' });
  try {
    await assert.rejects(state.library.load(data, () => {}, 'shelly'), /Native companion manifest is missing/);
    assert.deepEqual(state.calls, [
      '/assets/animation-intervals.json', 'faces', 'materials', 'environment', '/assets/presentation-actors.json',
    ]);
    assert.deepEqual(state.ensured, []);
    state.releaseManifests();
    state.gates.faces.reject(new Error('late face acquisition failure'));
    state.gates.materials.resolve(); state.gates.environment.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(state.ensured, []);
  } finally { state.restore(); }
});

test('parallel startup retains roster animation and companion owner validation', async t => {
  await t.test('rejects a missing roster animation binding', async () => {
    const animations = structuredClone(animation); delete animations.actors[data.roster[0].id];
    const state = setup({ animations });
    try {
      const pending = state.library.load(data, () => {}, 'shelly');
      state.releaseManifests(); state.releaseLibraries();
      await assert.rejects(pending, new RegExp(`Native animation intervals are unresolved: ${data.roster[0].id}`));
      assert.deepEqual(state.ensured, []);
    } finally { state.restore(); }
  });
  await t.test('rejects an unresolved companion owner', async () => {
    const companions = structuredClone(presentation); companions.owners.missing_roster_owner = Object.keys(companions.actors)[0];
    const state = setup({ presentation: companions });
    try {
      const pending = state.library.load(data, () => {}, 'shelly');
      state.releaseManifests(); state.releaseLibraries();
      await assert.rejects(pending, /Unresolved native companion binding: missing_roster_owner/);
      assert.deepEqual(state.ensured, []);
    } finally { state.restore(); }
  });
});
