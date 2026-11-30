import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { withCannonSource } from '../../../src/game/combat/cannon-source';
import { EffectGraphics } from '../../../src/render/effects/effects';
import { ProjectileGraphics } from '../../../src/render/combat/projectiles';
import { ModelLibrary } from '../../../src/render/actors/models';
import { CombatShadowGraphics, validateCombatShadows } from '../../../src/render/combat/combat-shadows';
import { PENNY_COMBAT_BUILD } from '../../../src/render/combat/penny-combat-build';
import { mergeCannonRecords, type PennyCombatSources } from '../../../src/render/combat/penny-combat-sources';
import type { GameData } from '../../../src/game/core/types';
import { NativeUI } from '../../../src/ui/core/native';
import { FighterLabelLibrary } from '../../../src/ui/combat/native-fighter-labels';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../public${path}`, new URL("../../", import.meta.url)), 'utf8'));
const base = read('/assets/game-data.json') as GameData;
const actor = read('/assets/native/penny_cannon_runtime/standalone-actor-manifest.json').actors.ArtilleryDudeTurret;
const source = { ...actor, ...actor.sourceRows, face: null };
const game = withCannonSource(base, source);
const extra = read(PENNY_COMBAT_BUILD.path);
const sources = { data: extra, graph: () => undefined } as unknown as PennyCombatSources;

test('the real effect and projectile manifests accept the exact cannon additions without replacing existing sources', async t => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => new Response(JSON.stringify(read(String(input)))));
  const effects = new EffectGraphics(), models = new ModelLibrary(), projectiles = new ProjectileGraphics(models);
  try {
    await effects.registerCannon(base, game, sources);
    await projectiles.registerCannon(base, sources);
    await effects.registerCannon(base, game, sources);
    const changed = { ...extra, effects: { ...extra.effects } };
    const existing = Object.keys(extra.effects).find(key => read('/assets/effects/manifest.json').effects[key]);
    assert.ok(existing);
    changed.effects[existing] = { ...changed.effects[existing], loop: !changed.effects[existing].loop };
    await assert.rejects(effects.registerCannon(base, game, { data: changed } as unknown as PennyCombatSources), /changed existing source/);
  } finally { effects.dispose(); projectiles.clear(); models.dispose(); }
});

test('the cannon shadow extension retains the original graph and rejects a substituted model', async () => {
  const shadows = new CombatShadowGraphics(), original = read('/assets/combat-shadows/manifest.json');
  shadows['manifest'] = original;
  await shadows.registerCannon(base, game, source);
  const registered = shadows['manifest']!;
  validateCombatShadows(registered, game);
  assert.equal(registered.graphs, original.graphs);
  assert.equal(original.characters.cannon, undefined);
  assert.throws(() => validateCombatShadows({ ...registered, summons: { ...registered.summons,
    cannon: { ...registered.summons.cannon, model: '/assets/models/substitute.glb' } } }, game), /binding is unresolved/);
  shadows.dispose();
});

test('source registry equality ignores object member order while preserving arrays, values and existing identities', () => {
  const item = { source: { a: 1, b: [1, 2] } }, base = { first: item };
  assert.equal(mergeCannonRecords(base, { first: { source: { b: [1, 2], a: 1 } } }).first, item);
  assert.throws(() => mergeCannonRecords(base, { first: { source: { a: 1, b: [2, 1] } } }), /changed existing source/);
});

test('cannon health labels reuse the original Medium badge timelines without changing the published data', () => {
  const original = read('/assets/native/fighter_labels/data.json'), data = structuredClone(original);
  const native = new NativeUI(read('/assets/native/fighter_labels/ui.json'));
  const labels = Reflect.construct(FighterLabelLibrary, [native, data, []]) as FighterLabelLibrary;
  labels.registerCannon(source.character);
  assert.deepEqual(labels.data.summons.cannon.character, source.character);
  assert.equal(original.summons.cannon, undefined);
  assert.throws(() => labels.registerCannon({ ...source.character, HealthBar: 'invented' }), /source is unresolved/);
  labels.dispose();
});
