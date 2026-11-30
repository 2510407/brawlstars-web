import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Mesh, PerspectiveCamera, Texture, Vector3 } from 'three';
import type { Bullet, GameData } from '../../../src/game/core/types';
import { CombatGraphLibrary } from '../../../src/render/combat/combat-clip';
import { ModelLibrary } from '../../../src/render/actors/models';
import { PENNY_COMBAT_BUILD } from '../../../src/render/combat/penny-combat-build';
import type { PennyCombatSources } from '../../../src/render/combat/penny-combat-sources';
import { ProjectileGraphics } from '../../../src/render/combat/projectiles';
import { projectileShadowScale } from '../../../src/render/combat/projectile-visual';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../public${path}`, new URL("../../", import.meta.url)), 'utf8'));
const base = read('/assets/game-data.json') as GameData;
const extra = read(PENNY_COMBAT_BUILD.path);
const bullet = (): Bullet => ({ id: 81, owner: 1, team: 0, x: 4, y: 7, vx: 1, vy: 0, remaining: 5,
  maxDistance: 6, radius: .1, damage: 1, super: false, kind: 'lob:cannon', hit: new Set(), bounces: 0,
  piercing: false, breakWalls: false, aim: { x: 9, y: 7 }, source: base.schemas!.projectiles.ArtilleryDudeTurretProjectile,
  origin: { x: 3, y: 7 }, traveled: 1, age: .1, landed: false, chainDepth: 0, flightDuration: 1.2, specialTrailState: 0 });

test('normal cannon shadow remains at the projectile ground position and disposes its owned materials', async t => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => new Response(JSON.stringify(read(String(input)))));
  const libraries = extra.graphs.map((entry: { path: string }) => {
    const graph = read(entry.path); return new CombatGraphLibrary(graph, graph.textures.map(() => new Texture()));
  }) as CombatGraphLibrary[];
  const frozen = libraries.map(library => JSON.stringify(library.graph));
  const sources = { data: extra, graph: (source: string, name: string) => libraries.find(l => l.graph.source === source && l.graph.exports[name] !== undefined) } as unknown as PennyCombatSources;
  const models = new ModelLibrary(), graphics = new ProjectileGraphics(models), camera = new PerspectiveCamera();
  camera.position.set(3, 5, 12); camera.lookAt(4, 0, 7); camera.updateMatrixWorld(true);
  try {
    await graphics.registerCannon(base, sources);
    const b = bullet(), root = graphics.create(b, true)!;
    assert.ok(root);
    const instance = graphics['instances'].get(b.id)!;
    assert.ok(instance.shadow); assert.ok(instance.warning);
    assert.notEqual(instance.shadow, instance.warning);
    let disposed = 0;
    for (const height of [0, .5, 2]) {
      root.position.set(b.x, height, b.y); graphics.update(b, camera); root.updateMatrixWorld(true);
      const position = instance.shadow.root.getWorldPosition(new Vector3());
      assert.equal(position.x, b.x); assert.equal(position.z, b.y);
      assert.ok(Math.abs(position.y - .025) < 1e-12);
      assert.equal(instance.shadow.root.scale.x, .02 * projectileShadowScale(height));
      assert.equal(instance.shadow.root.rotation.x, -Math.PI / 2);
    }
    instance.shadow.root.traverse(node => { if (node instanceof Mesh) {
      assert.equal(node.renderOrder, -20);
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) material.addEventListener('dispose', () => disposed++);
    } });
    graphics.release(b.id); assert.ok(disposed > 0);
    assert.equal(graphics.diagnostics.sourceInstances, 0);
    assert.equal(instance.shadow.root.children.length, 0);
    assert.deepEqual(libraries.map(library => JSON.stringify(library.graph)), frozen);
  } finally { graphics.clear(); libraries.forEach(l => l.dispose()); models.dispose(); }
});

test('a missing registered shadow export fails before allocating a projectile instance', async t => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => new Response(JSON.stringify(read(String(input)))));
  const models = new ModelLibrary(), graphics = new ProjectileGraphics(models);
  try {
    await graphics.registerCannon(base, { data: extra, graph: () => undefined } as unknown as PennyCombatSources);
    assert.throws(() => graphics.create(bullet(), false), /shadow graph is missing/);
    assert.equal(graphics.diagnostics.sourceInstances, 0);
  } finally { graphics.clear(); models.dispose(); }
});

test('shadow scale requires an explicit valid height and saturates at the native maximum', () => {
  assert.equal(projectileShadowScale(0), Math.fround(.2));
  assert.equal(projectileShadowScale(100), 1.5);
  for (const height of [-1, NaN, Infinity, Number.MAX_VALUE]) assert.throws(() => projectileShadowScale(height), /height/);
});
