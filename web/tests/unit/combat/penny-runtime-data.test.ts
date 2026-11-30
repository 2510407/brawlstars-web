import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CombatTimeline, type CombatGraph } from '../../../src/render/combat/combat-clip';
import { PENNY_RUNTIME_BUILD } from '../../../src/render/combat/penny-runtime-build';

const PUBLIC = new URL('../../../public/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, PUBLIC), 'utf8')) as any;
const bytes = (path: string) => readFileSync(new URL(path.startsWith('/') ? `.${path}` : path, PUBLIC));
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const SOURCE = '../../research/native/combat-summons/penny-runtime-adapter/';

test('published Penny runtime manifests match the source manifests and build pins', () => {
  assert.deepEqual(PENNY_RUNTIME_BUILD.build, { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' });
  assert.equal(PENNY_RUNTIME_BUILD.actor, 'ArtilleryDudeTurret');
  assert.equal(PENNY_RUNTIME_BUILD.status, 'static-runtime-manifests-not-registered');
  assert.equal(PENNY_RUNTIME_BUILD.registration, 'none');

  const publication = JSON.parse(readFileSync(new URL('../../../../research/native/combat-summons/penny-runtime-publication.json', import.meta.url), 'utf8'));
  const buildConstant = readFileSync(new URL('../../../src/render/combat/penny-runtime-build.ts', import.meta.url));
  assert.equal(publication.status, 'ready-for-review');
  assert.equal(publication.buildMetadata.path, 'web/src/render/penny-runtime-build.ts');
  assert.equal(publication.buildMetadata.bytes, buildConstant.byteLength);
  assert.equal(publication.buildMetadata.sha256, sha256(buildConstant));

  for (const [name, pin] of Object.entries(PENNY_RUNTIME_BUILD.manifests)) {
    const publicBytes = bytes(pin.url);
    const sourceBytes = readFileSync(new URL(`${SOURCE}${name}.json`, new URL("../../", import.meta.url)));
    const publicationPin = publication.outputs[`web/public${pin.url}`];
    assert.ok(publicationPin, name);
    assert.equal(publicationPin.bytes, pin.bytes, name);
    assert.equal(publicationPin.sha256, pin.sha256, name);
    assert.equal(publicBytes.byteLength, pin.bytes, name);
    assert.equal(sha256(publicBytes), pin.sha256, name);
    assert.deepEqual(publicBytes, sourceBytes, `${name} source bytes`);
  }
});

test('Penny turret actor aliases, model bytes and authored animation intervals stay pinned', () => {
  const actorManifest = read('assets/native/penny_cannon_runtime/standalone-actor-manifest.json');
  const animationManifest = read('assets/native/penny_cannon_runtime/native-animation-manifest.json');
  const actor = actorManifest.actors.ArtilleryDudeTurret;
  assert.ok(actor);
  assert.deepEqual(actor.animationAliases, { idle: 'idle', attack: 'attack', spawn: 'spawn' });
  assert.equal(actor.model, PENNY_RUNTIME_BUILD.references.model.url);
  const model = bytes(actor.model);
  assert.equal(model.byteLength, PENNY_RUNTIME_BUILD.references.model.bytes);
  assert.equal(sha256(model), '79eaa84c6f73819d21fa72680f7f54365f0a63f9340c168a506ef2f0380f5a37');

  const bindings = animationManifest.actors.ArtilleryDudeTurret.bindings;
  assert.deepEqual(Object.keys(bindings).sort(), ['attack', 'idle', 'spawn']);
  assert.deepEqual(Object.fromEntries(Object.entries(bindings).map(([alias, value]: [string, any]) => [alias, {
    clip: value.clip, file: value.file, field: value.field, reference: value.reference,
    start: value.start, end: value.end, sourceStart: value.sourceStart, sourceEnd: value.sourceEnd,
    frameCount: value.frameCount, frameRate: value.frameRate, poseOnly: value.poseOnly,
  }])), {
    attack: { clip: 'attack', file: 'penny_turret_attack.glb', field: 'PrimarySkillRecoilAnim', reference: 'ArtilleryTurretDefaultAttack', start: 0, end: 28, sourceStart: 0, sourceEnd: -1, frameCount: 29, frameRate: 30, poseOnly: false },
    idle: { clip: 'idle', file: 'penny_turret_idle.glb', field: 'IdleAnim', reference: 'ArtilleryTurretDefaultIdle', start: 0, end: 0, sourceStart: 0, sourceEnd: -1, frameCount: 1, frameRate: 0, poseOnly: true },
    spawn: { clip: 'spawn', file: 'penny_turret_spawn.glb', field: 'DeployAnim', reference: 'ArtilleryTurretDefaultSpawn', start: 0, end: 35, sourceStart: 0, sourceEnd: 35, frameCount: 39, frameRate: 30, poseOnly: false },
  });
  assert.equal(bindings.idle.looping, true);
  assert.equal('restPose' in bindings.idle, false);
});

test('five Penny material textures retain canonical shared public reference identities', () => {
  const manifest = read('assets/native/penny_cannon_runtime/native-material-manifest.json');
  const expected = PENNY_RUNTIME_BUILD.references.textures;
  assert.equal(Object.keys(manifest.textures).length, 5);
  assert.deepEqual(Object.keys(manifest.textures).sort(), Object.keys(expected).sort());

  const sharedReferences = new Map<string, (typeof expected)[keyof typeof expected]>();
  for (const [name, ref] of Object.entries(expected)) {
    const texture = manifest.textures[name];
    assert.equal(texture.path, ref.url, name);
    assert.equal(texture.sha256, ref.sha256, name);
    const asset = bytes(ref.url);
    assert.equal(asset.byteLength, ref.bytes, name);
    assert.equal(sha256(asset), ref.sha256, name);
    sharedReferences.set(name, ref);
  }
  assert.equal(sharedReferences.size, 5);

  const materials = manifest.actors.ArtilleryDudeTurret.materials;
  assert.equal(materials.length, 2);
  let references = 0;
  for (const material of materials) for (const sourceName of Object.values(material.textures) as string[]) {
    const canonical = sharedReferences.get(sourceName);
    assert.ok(canonical, `${material.name}/${sourceName} has one canonical reference`);
    assert.equal(PENNY_RUNTIME_BUILD.references.textures[sourceName as keyof typeof PENNY_RUNTIME_BUILD.references.textures], canonical, `${material.name}/${sourceName} reference identity`);
    references++;
  }
  assert.ok(references > 5);
});

test('published Penny FX package has eight source roots and four hashed graph/atlas files', () => {
  const fx = read('assets/native/penny_cannon_fx/manifest.json');
  assert.equal(fx.assetId, 'penny_normal_combat_effects');
  assert.deepEqual(fx.build, PENNY_RUNTIME_BUILD.build);
  assert.equal(fx.files.length, 4);
  assert.equal(fx.files.length + 1, 5, 'manifest plus four published files');
  for (const item of fx.files) {
    const content = bytes(`assets/native/penny_cannon_fx/${item.path}`);
    assert.equal(content.byteLength, item.bytes, item.path);
    assert.equal(sha256(content), item.sha256, item.path);
  }

  const expectedExports = {
    'sc/effects.sc': { shadow_normal_circle: 1501 },
    'sc/effects_brawler.sc': {
      fireball_explosion_ulti_blue: 61747, fireball_explosion_ulti_red: 61739,
      fireball_ground: 61721, fireball_ground_red: 61720,
      penny_wood_frag_1: 61315, penny_wood_frag_2: 61314, penny_wood_frag_3: 61313,
    },
  };
  const rootCount = Object.values(expectedExports).reduce((count, exports) => count + Object.keys(exports).length, 0);
  assert.equal(rootCount, 8);
  assert.deepEqual(Object.fromEntries(Object.entries(fx.graphs).map(([source, entry]: [string, any]) => [source, entry.exports])), expectedExports);

  for (const [source, entry] of Object.entries(fx.graphs) as [string, any][]) {
    const graph = read(`assets/native/penny_cannon_fx/${entry.path}`) as CombatGraph;
    assert.equal(graph.source, source);
    assert.equal(graph.sourceSha256, entry.sourceSha256);
    assert.deepEqual(graph.exports, entry.exports);
    assert.deepEqual(graph.textures.map(texture => texture.path), entry.atlases.map((atlas: any) => atlas.url));
    for (const texture of graph.textures) {
      assert.ok(texture.path.startsWith('/assets/native/penny_cannon_fx/'), texture.path);
      assert.equal(sha256(bytes(texture.path)), texture.sha256, texture.path);
    }
    for (const [exportName, root] of Object.entries(entry.exports) as [string, number][]) {
      const clip = graph.clips[root];
      assert.ok(clip, `${source}:${exportName} has a root clip`);
      const timeline = new CombatTimeline(graph, root, 0, Math.random, true);
      for (const time of [0, 0.1]) {
        const parts = timeline.sample(time, 0);
        assert.ok(parts.length > 0, `${source}:${exportName} sample at ${time}`);
        for (const part of parts) assert.ok(part.matrix.every(Number.isFinite) && part.color.every(Number.isFinite), `${source}:${exportName}`);
      }
    }
  }
});

test('all 54 reused Penny effect roots resolve to existing public graphs and their textures', () => {
  const fx = read('assets/native/penny_cannon_fx/manifest.json');
  const reused = fx.reusedExistingRoots as Record<string, { sourceSC: string; export: string; clipId: number; graph: string; graphSha256: string; atlases: unknown[] }>;
  assert.equal(fx.reuseCount, 54);
  assert.equal(Object.keys(reused).length, 54);
  const graphCache = new Map<string, CombatGraph>();

  for (const [binding, item] of Object.entries(reused)) {
    assert.equal(binding, `${item.sourceSC}:${item.export}`);
    assert.ok(item.graph.startsWith('web/public/assets/effects/graphs/'), item.graph);
    const graphBytes = readFileSync(new URL(`../../${item.graph}`, new URL("../../", import.meta.url)));
    assert.equal(sha256(graphBytes), item.graphSha256, binding);
    let graph = graphCache.get(item.graph);
    if (!graph) { graph = JSON.parse(graphBytes.toString('utf8')) as CombatGraph; graphCache.set(item.graph, graph); }
    assert.equal(graph.exports[item.export], item.clipId, binding);
    assert.ok(graph.clips[item.clipId], `${binding} root clip`);
    for (const texture of graph.textures) {
      assert.ok(texture.path.startsWith('/assets/'), `${binding}/${texture.path}`);
      assert.equal(sha256(bytes(texture.path)), texture.sha256, `${binding}/${texture.path}`);
    }
  }
});
