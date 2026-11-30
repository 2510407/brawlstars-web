import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mergeShieldSuperEffects, loadShieldSuperEffects } from '../../../src/render/combat/shield-super-effects';
import type { EffectManifest } from '../../../src/render/effects/effects-source';

const packagePath = '/assets/native/rosa-shield-super/f48e866c6aa122022bcf0c28/package.fbe4eceaa4499766946e9010f3002119bf9e3b699d9ee3792a4ee5738df1ed62.json';
const packageData = JSON.parse(readFileSync(new URL(`../public${packagePath}`, new URL("../../", import.meta.url)), 'utf8'));
const baseManifest = JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json', import.meta.url), 'utf8')) as EffectManifest;
const baseGraph = baseManifest.graphs['sc/effects_brawler.sc'];
const game = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const localRead = (path: string) => readFileSync(new URL(`../public${path}`, new URL("../../", import.meta.url)));

test('loads the APK-pinned normal-only package and merges its scoped graph without replacing the base subset', async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const path = String(input); requests.push(path); return new Response(localRead(path));
  });
  const loaded = await loadShieldSuperEffects(game);
  const merged = mergeShieldSuperEffects({ ...baseManifest, skills: { ...(baseManifest.skills ?? {}) } }, loaded);
  assert.equal(loaded.data.source.skill.LoopEffect, 'rosa_def_ulti_loop');
  assert.equal(loaded.data.source.skill.OverchargedLoopEffect, 'rosa_def_overcharge_loop');
  assert.equal(Object.hasOwn(loaded.data.effects, 'rosa_def_overcharge_loop'), false);
  assert.equal(loaded.graph.source, 'sc/effects_brawler.sc#rosa_def_ulti_loop');
  assert.equal(merged.effects.rosa_def_ulti_loop.components[0].type, 'MovieClip');
  const movie = merged.effects.rosa_def_ulti_loop.components[0];
  assert.equal(movie.type === 'MovieClip' ? movie.sc : '', 'sc/effects_brawler.sc#rosa_def_ulti_loop');
  assert.equal(merged.skills?.RosaUlti?.LoopEffect, 'rosa_def_ulti_loop');
  assert.equal(merged.skills?.RosaUlti?.OverchargedLoopEffect, 'rosa_def_overcharge_loop');
  assert.deepEqual(merged.graphs['sc/effects_brawler.sc'], baseGraph);
  assert.equal(merged.graphs['sc/effects_brawler.sc#rosa_def_ulti_loop'].path, packageData.graphs['sc/effects_brawler.sc#rosa_def_ulti_loop'].path);
  assert.equal(requests.length, packageData.files.length + 1);
  assert.ok(requests.includes(packagePath));
});

test('refuses a conflicting base effect or a modified package file', async t => {
  let corruptPath = '';
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const path = String(input);
    if (path === corruptPath) return new Response('{}');
    return new Response(localRead(path));
  });
  const loaded = await loadShieldSuperEffects(game);
  const conflicting = { ...baseManifest, effects: { ...baseManifest.effects, rosa_def_ulti_loop: { ...loaded.data.effects.rosa_def_ulti_loop, loop: false } } };
  assert.throws(() => mergeShieldSuperEffects(conflicting, loaded), /collision/);
  corruptPath = packageData.graphs['sc/effects_brawler.sc#rosa_def_ulti_loop'].path;
  await assert.rejects(loadShieldSuperEffects(game), /identity changed/);
});
