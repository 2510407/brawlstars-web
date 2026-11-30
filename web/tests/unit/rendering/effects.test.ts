import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import { combatDependencies } from '../../../src/game/combat/combat-source';
import { sampleCurve, type Curve, type EffectManifest, type NativeEmitter, type Triple } from '../../../src/render/effects/effects-source';
import { EffectParticles } from '../../../src/render/effects/effect-particles';
import { Match } from '../../../src/game/core/match';
import { CombatTimeline, type CombatGraph } from '../../../src/render/combat/combat-clip';
import type { Arena, GameData } from '../../../src/game/core/types';

const PUBLIC = new URL('../../../public/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, PUBLIC), 'utf8'));
const DATA = read('assets/game-data.json') as GameData;
const FX = read('assets/effects/manifest.json') as EffectManifest;
const ARENA: Arena = { Name: 'effects-test', TID: '', Map: '', displayName: 'Effects test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 31 }, () => '.'.repeat(31)) };

test('default combat closure includes direct Super areas and their projectile children', () => {
  const dependencies = combatDependencies(DATA.roster.map(brawler => ({ brawler })), DATA);
  assert.equal(dependencies.areas.size, 78); assert.equal(dependencies.projectiles.size, 187);
  for (const name of dependencies.areas) assert.ok(FX.areas[name], name);
  for (const name of dependencies.projectiles) assert.ok(FX.projectiles[name], name);
  assert.ok(dependencies.projectiles.has('CrowUltiProjectile'));
  assert.ok(dependencies.projectiles.has('FishTankUltiProjectile'));
  assert.ok(dependencies.projectiles.has('MechanicTurretProjectile'));
});

test('native Bezier layout preserves endpoint vectors and nonlinear easing', () => {
  assert.equal(sampleCurve(12, 0.5), 12);
  assert.equal(sampleCurve([2, 10], 0.25), 4);
  const curve: Curve<number> = [0.25, 0, 0.75, 1, 20, 40];
  assert.equal(sampleCurve(curve, -1), 20); assert.equal(sampleCurve(curve, 2), 40);
  assert.ok(Math.abs(sampleCurve(curve, 0.5) - 30) < 1e-5);
  assert.ok(sampleCurve(curve, 0.2) < 24);
  assert.deepEqual(sampleCurve<Triple>([0.3, 0.3, 0.7, 0.7, [1, 2, 3], [4, 5, 6]], 1), [4, 5, 6]);
});

test('every extracted emitter render/physics curve samples finite source values', () => {
  for (const [name, source] of Object.entries(FX.emitters)) {
    assert.equal(source.emitterDataVersion, 2, name);
    for (const t of [0, 0.25, 0.5, 1]) {
      for (const key of ['alpha', 'angle', 'angleJitter', 'rotationSpeed', 'rotationSpeedJitter', 'scale', 'scaleJitter', 'globalScale'] as const) assert.ok(Number.isFinite(sampleCurve(source.render[key], t)), `${name}/${key}`);
      assert.ok(sampleCurve(source.emitter.gravity, t).every(Number.isFinite), name);
      assert.ok(sampleCurve(source.render.color, t).every(Number.isFinite), name);
      assert.ok(Number.isFinite(sampleCurve(source.emitter.lifetime, t)), name);
    }
  }
});

test('source emission respects count limits, pause, stop and particle drainage', () => {
  const origin = new Vector3(10, 0, 15);
  const impact = new EffectParticles(FX.emitters.barley_def_atk_impact, () => 0.5);
  impact.advance(0.05, origin, 0);
  assert.equal(impact.particles.length, 1);
  const before = JSON.stringify(impact.particles);
  impact.advance(0.05, origin, 0); assert.equal(JSON.stringify(impact.particles), before);
  impact.advance(1, origin, 0, true); assert.equal(impact.particles.length, 0);
  const trail = new EffectParticles(FX.emitters.rocketsmoke_long_blue, () => 0.5);
  const nativeCadence = JSON.parse(readFileSync(new URL('../../../../research/native/particle-simulation/native-fixtures.json',import.meta.url),'utf8')).cadenceSmoke;
  assert.equal(nativeCadence.sourceEmitter,'rocketsmoke_long_blue');
  trail.advance(0.2, origin, 0); assert.equal(trail.particles.length, nativeCadence.results[0].particles.length);
  trail.advance(1, origin, 0, true); assert.equal(trail.particles.length, 0);
  assert.throws(() => trail.advance(0.1, origin, 0));
});

test('all extracted emitters advance locally with finite bounded particles', () => {
  const origin = new Vector3();
  for (const [name, source] of Object.entries(FX.emitters)) {
    const emitter = new EffectParticles(source as NativeEmitter, () => 0.5);
    emitter.advance(0.25, origin, 0.5);
    assert.ok(emitter.particles.length <= Math.min(256, source.emitter.maxParticleCount), name);
    for (const p of emitter.particles) assert.ok([...p.position.toArray(), ...p.velocity.toArray(), p.life].every(Number.isFinite), name);
    emitter.advance(3, origin, 0.5, true);
  }
});

test('effect SC exports contain valid animated hierarchy placements', () => {
  let exports = 0;
  for (const entry of Object.values(FX.graphs)) {
    const graph = read(entry.path.slice(1)) as CombatGraph;
    assert.deepEqual(graph.modifiers, {}); assert.deepEqual(graph.texts, {});
    for (const id of Object.values(graph.exports)) {
      const timeline = new CombatTimeline(graph, id), clip = graph.clips[id];
      for (const time of [0, 0.1, 0.5, 1]) {
        const parts = timeline.sample(time, clip ? Math.floor(time * clip.fps) % clip.frames.length : 0);
        for (const p of parts) assert.ok(p.matrix.every(Number.isFinite) && p.color.every(Number.isFinite));
      }
      exports++;
    }
  }
  assert.ok(exports > 1800, `${exports} effect exports`);
});

function fixture(id: string) {
  const m = new Match(DATA, ARENA, id, 'Normal', 72);
  for (const f of m.fighters) Object.assign(f, { x: 2, y: 2, shield: 0, cooldown: 9999, nextThink: Infinity, path: [], hp: 1e6, maxHp: 1e6 });
  Object.assign(m.player, { x: 10, y: 20, cooldown: 0, superCharge: 1 });
  return m;
}
test('visual events distinguish a nearer character, a blocking wall and maximum range', () => {
  const character = fixture('piper'); Object.assign(character.fighters[3], { x: 10, y: 19.4 }); character.grid.cells[18][10] = 'M';
  character.attack(character.player, { x: 10, y: 15 }, false); character.step(0.05);
  assert.deepEqual(character.events.filter(e => e.visual?.kind === 'projectile').map(e => e.visual!.trigger), ['HitEffectChar']);
  const wall = fixture('piper'); wall.grid.cells[18][10] = 'M'; wall.attack(wall.player, { x: 10, y: 15 }, false);
  for (let i = 0; i < 15; i++) wall.step(0.05);
  assert.deepEqual(wall.events.filter(e => e.visual?.kind === 'projectile').map(e => e.visual!.trigger), ['HitEffectEnv']);
  const range = fixture('piper'); range.attack(range.player, { x: 10, y: 15 }, false);
  for (let i = 0; i < 30; i++) range.step(0.05);
  assert.deepEqual(range.events.filter(e => e.visual?.kind === 'projectile').map(e => e.visual!.trigger), ['MaxRangeReachedEffect']);
});
test('instant area creation survives one simulation tick and delayed throws emit a single terminal trigger', () => {
  const m = fixture('dynamike'); m.attack(m.player, { x: 10, y: 20 }, true);
  for (let i = 0; i < 40; i++) m.step(0.05);
  const projectiles = m.events.filter(e => e.visual?.kind === 'projectile' && e.visual.trigger === 'MaxRangeReachedEffect');
  const areas = m.events.filter(e => e.visual?.kind === 'area' && e.visual.trigger === 'Effect');
  assert.equal(projectiles.length, 1); assert.ok(areas.length > 0);
  assert.ok(areas.every(e => Number.isInteger(e.visual!.entityId)));
});
