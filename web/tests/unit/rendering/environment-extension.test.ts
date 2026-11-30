import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { ModelLibrary } from '../../../src/render/actors/models.ts';
import type { SceneTextureManifest } from '../../../src/render/terrain/scene-textures.ts';

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)), '../public');
const basePath = '/assets/materials/environment.json';
const extensionPath = '/assets/native/mapmaker/environment.json';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const publicFile = (path: string) => readFile(resolve(root, `.${path}`));

test('mapmaker environment manifests extend the base without changing published identities', async () => {
  const baseBytes = await publicFile(basePath);
  const extensionBytes = await publicFile(extensionPath);
  const base = JSON.parse(baseBytes.toString('utf8'));
  const extension = JSON.parse(extensionBytes.toString('utf8'));
  const files = new Map<string, Uint8Array>([[basePath, baseBytes], [extensionPath, extensionBytes]]);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const bytes = files.get(path) ?? await publicFile(path);
    const body = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(body).set(bytes);
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  try {
    const library = new ModelLibrary();
    const build = base.build as { version: string; sha: string };
    await library.environmentMaterials.load(build, basePath, sha256(baseBytes));

    const existingId = Object.keys(base.actors).find(id => base.actors[id].materials.length > 0)!;
    const existingActor = library.environmentMaterials.modelIdentity(existingId)!;
    const existingRecipe = existingActor.materials[0];
    const addedId = Object.keys(extension.actors).find(id => !base.actors[id]);
    assert.ok(addedId, 'extension contributes an actor absent from the base manifest');
    const addedPath = extension.actors[addedId].model;

    await library.extendEnvironments(build, { [addedId]: addedPath }, { path: extensionPath, sha256: sha256(extensionBytes) });
    const addedActor = library.environmentMaterials.modelIdentity(addedId)!;
    assert.strictEqual(library.environmentMaterials.modelIdentity(existingId), existingActor);
    assert.strictEqual(library.environmentMaterials.modelIdentity(existingId)!.materials[0], existingRecipe);
    library.environmentMaterials.require(addedId);
    assert.deepEqual((library as unknown as { paths: Map<string, string> }).paths.get(addedId), addedPath);

    const changes = [
      ['actors', existingId, (value: Record<string, unknown>) => { value.modelSha256 = 'changed'; }],
      ['textures', Object.keys(base.textures)[0], (value: Record<string, unknown>) => { value.sourceSha256 = 'changed'; }],
      ['graphs', Object.keys(base.graphs)[0], (value: Record<string, unknown>) => { value.sha256 = 'changed'; }],
      ['animatedTextures', Object.keys(base.animatedTextures)[0], (value: Record<string, unknown>) => { value.export = 'changed'; }],
    ] as const;
    for (const [section, id, mutate] of changes) {
      const altered = structuredClone(extension);
      mutate(altered[section][id]);
      const path = `/__altered-${section}.json`;
      files.set(path, jsonBytes(altered));
      await assert.rejects(
        library.environmentMaterials.load(build, path, sha256(files.get(path)!), true),
        new RegExp(`existing ${section}`),
      );
      assert.strictEqual(library.environmentMaterials.modelIdentity(existingId), existingActor, `${section} rejection leaves the base actor published`);
      assert.strictEqual(library.environmentMaterials.modelIdentity(addedId), addedActor, `${section} rejection leaves the extension actor published`);
    }

    const wrongBuild = structuredClone(extension);
    wrongBuild.build.sha = 'different-build';
    const wrongBuildPath = '/__wrong-build.json';
    files.set(wrongBuildPath, jsonBytes(wrongBuild));
    await assert.rejects(library.environmentMaterials.load(build, wrongBuildPath, sha256(files.get(wrongBuildPath)!), true), /different APK build/);
    await assert.rejects(library.environmentMaterials.load(build, extensionPath, '0'.repeat(64), true), /identity changed/);
    assert.strictEqual(library.environmentMaterials.modelIdentity(existingId), existingActor);
    assert.strictEqual(library.environmentMaterials.modelIdentity(addedId), addedActor);

    const aliasId = Object.keys(extension.animatedTextures).find(id => extension.animatedTextures[id].graphKey === 'mapmaker:sc/effects.sc');
    assert.ok(aliasId, 'mapmaker manifest provides a distinct graph key for its partial extraction');
    const alias = extension.animatedTextures[aliasId];
    const baseGraph = base.graphs['sc/effects.sc'];
    const aliasGraph = extension.graphs[alias.graphKey];
    assert.equal(alias.source, 'sc/effects.sc');
    assert.equal(alias.sourceSha256, baseGraph.sourceSha256);
    assert.equal(aliasGraph.sourceSha256, baseGraph.sourceSha256);

    const originalBaseGraph = JSON.parse((await publicFile(baseGraph.path)).toString('utf8'));
    const originalAliasGraph = JSON.parse((await publicFile(aliasGraph.path)).toString('utf8'));
    assert.equal(sha256(await publicFile(baseGraph.path)), baseGraph.sha256);
    assert.equal(sha256(await publicFile(aliasGraph.path)), aliasGraph.sha256);
    assert.equal(originalBaseGraph.source, 'sc/effects.sc');
    assert.equal(originalBaseGraph.sourceSha256, baseGraph.sourceSha256);
    assert.equal(Object.keys(originalBaseGraph.clips).length, baseGraph.clips);
    assert.ok(baseGraph.clips > 1, 'base graph retains its full animation set');
    assert.equal(Object.keys(originalAliasGraph.clips).length, aliasGraph.clips);
    assert.ok(aliasGraph.clips > 0 && aliasGraph.clips < baseGraph.clips, 'the mapmaker graph remains a partial extraction');

    const syntheticManifest = structuredClone(extension) as SceneTextureManifest;
    const sourceHash = baseGraph.sourceSha256 as string;
    const graph = () => ({ build, source: 'sc/effects.sc', sourceSha256: sourceHash, exports: {}, modifiers: {}, texts: {}, matrices: [], colors: [], shapes: {}, clips: {}, textures: [] });
    for (const [key, path] of [['sc/effects.sc', '/__base-zero-texture-graph'], ['mapmaker:sc/effects.sc', '/__mapmaker-zero-texture-graph']]) {
      const bytes = jsonBytes(graph());
      files.set(path, bytes);
      syntheticManifest.graphs![key] = { path, sha256: sha256(bytes), sourceSha256: sourceHash };
    }
    library.environmentMaterials.sceneTextures.load(syntheticManifest);
    const graphAccess = library.environmentMaterials.sceneTextures as unknown as { graph(source: string, graphKey?: string): Promise<{ graph: { sourceSha256: string; clips: Record<string, unknown> } }> };
    const [baseCachedGraph, aliasCachedGraph] = await Promise.all([
      graphAccess.graph('sc/effects.sc', 'sc/effects.sc'),
      graphAccess.graph('sc/effects.sc', 'mapmaker:sc/effects.sc'),
    ]);
    assert.notStrictEqual(aliasCachedGraph, baseCachedGraph, 'graphKey keeps the partial extraction separate from the base cache entry');
    assert.strictEqual(await graphAccess.graph('sc/effects.sc', 'mapmaker:sc/effects.sc'), aliasCachedGraph);
    assert.equal(baseCachedGraph.graph.sourceSha256, sourceHash);
    assert.equal(aliasCachedGraph.graph.sourceSha256, sourceHash);
    library.environmentMaterials.sceneTextures.dispose();
  } finally {
    globalThis.fetch = originalFetch;
  }
});
