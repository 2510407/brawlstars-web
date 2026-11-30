import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Group, Mesh, BoxGeometry } from 'three';
import { ModelLibrary, type ActorModel } from '../../../src/render/actors/models';
import { NativeActorMaterial } from '../../../src/render/materials/native-materials';
import { PENNY_RUNTIME_BUILD } from '../../../src/render/combat/penny-runtime-build';
import { combatBodyScale, COMBAT_BODY_BUILD } from '../../../src/render/combat/combat-body';
import { PennyCannonLibrary } from '../../../src/render/combat/penny-cannon';

const roots = {
  '/assets/native/penny_cannon_runtime/standalone-actor-manifest.json': 'research/native/combat-summons/penny-runtime-adapter/standalone-actor-manifest.json',
  '/assets/native/penny_cannon_runtime/native-animation-manifest.json': 'research/native/combat-summons/penny-runtime-adapter/native-animation-manifest.json',
  '/assets/native/penny_cannon_runtime/native-material-manifest.json': 'research/native/combat-summons/penny-runtime-adapter/native-material-manifest.json'
};
const originals = { loadStandalone: ModelLibrary.prototype.loadStandalone, ensure: ModelLibrary.prototype.ensure,
  sourcePresentation: ModelLibrary.prototype.sourcePresentation, renderFaces: ModelLibrary.prototype.renderFaces, dispose: ModelLibrary.prototype.dispose };

async function installFetch() {
  const files = new Map<string, ArrayBuffer>();
  for (const [url, path] of Object.entries(roots)) {
    const bytes = await readFile(new URL(`../../${path}`, new URL("../../", import.meta.url)));
    files.set(url, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input), bytes = files.get(url);
    return bytes ? new Response(bytes.slice(0), { status: 200 }) : new Response('missing', { status: 404 });
  }) as typeof fetch;
}

function restore() {
  ModelLibrary.prototype.loadStandalone = originals.loadStandalone;
  ModelLibrary.prototype.ensure = originals.ensure;
  ModelLibrary.prototype.sourcePresentation = originals.sourcePresentation;
  ModelLibrary.prototype.renderFaces = originals.renderFaces;
  ModelLibrary.prototype.dispose = originals.dispose;
}

test('Penny cannon validates published source manifests and exposes compatible source rows', async () => {
  await installFetch();
  let received: unknown[] = [];
  ModelLibrary.prototype.loadStandalone = (async function (data, animation, faces, materials) {
    received = [data, animation, faces, materials];
  }) as typeof ModelLibrary.prototype.loadStandalone;
  ModelLibrary.prototype.dispose = (() => {}) as typeof ModelLibrary.prototype.dispose;
  try {
    const library = await PennyCannonLibrary.load();
    assert.equal(library.source.id, 'ArtilleryDudeTurret');
    assert.equal(library.source.character.Name, 'ArtilleryDudeTurret');
    assert.equal(library.source.skin?.Name, 'ArtilleryTurretDefault');
    assert.equal(library.source.skinConf.Name, 'ArtilleryTurretDefault');
    assert.equal(received.length, 4);
    assert.deepEqual(received[2], { path: PENNY_RUNTIME_BUILD.references.faces.url, sha256: PENNY_RUNTIME_BUILD.references.faces.sha256 });
    assert.equal((received[3] as { path: string }).path, PENNY_RUNTIME_BUILD.manifests['native-material-manifest'].url);
    library.dispose();
    assert.throws(() => library.instantiate(), /disposed/);
    await assert.rejects(library.ensure(), /disposed/);
  } finally { restore(); }
});

test('failed package initialization disposes its model library and a fresh load can retry', async () => {
  await installFetch();
  let initialization = 0, releases = 0;
  ModelLibrary.prototype.loadStandalone = (async function () { if (++initialization === 1) throw new Error('injected initialization failure'); }) as typeof ModelLibrary.prototype.loadStandalone;
  ModelLibrary.prototype.dispose = (() => { releases++; }) as typeof ModelLibrary.prototype.dispose;
  try {
    await assert.rejects(PennyCannonLibrary.load(), /injected initialization failure/);
    assert.equal(releases, 1);
    const retry = await PennyCannonLibrary.load();
    retry.dispose();
    assert.equal(initialization, 2);
    assert.equal(releases, 2);
  } finally { restore(); }
});

test('ensure failures may retry and disposal waits for pending source model acquisition', async () => {
  await installFetch();
  ModelLibrary.prototype.loadStandalone = (async () => {}) as typeof ModelLibrary.prototype.loadStandalone;
  let attempts = 0, releaseModel!: () => void, releases = 0;
  ModelLibrary.prototype.ensure = (async function () {
    if (++attempts === 1) throw new Error('injected model failure');
    await new Promise<void>(resolve => { releaseModel = resolve; });
  }) as typeof ModelLibrary.prototype.ensure;
  ModelLibrary.prototype.dispose = (() => { releases++; }) as typeof ModelLibrary.prototype.dispose;
  try {
    const library = await PennyCannonLibrary.load();
    await assert.rejects(library.ensure(), /injected model failure/);
    const pending = library.ensure();
    library.dispose();
    assert.equal(releases, 0);
    releaseModel(); await assert.rejects(pending, /disposed/);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(releases, 1);
    await assert.rejects(library.ensure(), /disposed/);
  } finally { restore(); }
});

test('instantiated clone uses source materials and native source scale', async () => {
  await installFetch();
  ModelLibrary.prototype.loadStandalone = (async () => {}) as typeof ModelLibrary.prototype.loadStandalone;
  let context: string | undefined, stopped = 0;
  const root = new Group(), mesh = new Mesh(new BoxGeometry(), new NativeActorMaterial()); root.add(mesh);
  ModelLibrary.prototype.sourcePresentation = (() => ({ root, mixer: {} as ActorModel['mixer'], actions: new Map(), current: 'idle', members: [],
    play() {}, sequence() {}, update() {}, stop() { stopped++; } })) as typeof ModelLibrary.prototype.sourcePresentation;
  ModelLibrary.prototype.renderFaces = (() => {}) as typeof ModelLibrary.prototype.renderFaces;
  ModelLibrary.prototype.dispose = (() => {}) as typeof ModelLibrary.prototype.dispose;
  ModelLibrary.prototype.ensure = (async () => {}) as typeof ModelLibrary.prototype.ensure;
  try {
    const library = await PennyCannonLibrary.load();
    const modelLibrary = (library as unknown as { models: ModelLibrary }).models;
    modelLibrary.materials.setContext = ((material: NativeActorMaterial, value: 'menu' | 'source') => { context = value; material.context = value; }) as ModelLibrary['materials']['setContext'];
    const actor = library.instantiate();
    assert.equal(context, 'source');
    assert.equal(actor.root.scale.x, combatBodyScale(library.source.character) / COMBAT_BODY_BUILD.logicUnits);
    actor.stop(); library.dispose();
    assert.equal(stopped, 1);
  } finally { restore(); }
});
