import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nativeProjectileTrails, PROJECTILE_TRAIL_SOURCE } from '../../../src/game/combat/projectile-trails-source';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData, Row } from '../../../src/game/core/types';

const FIXTURE = JSON.parse(readFileSync(new URL('../../../../research/native/projectile-special/native-fixtures.json', import.meta.url), 'utf8'));
const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: Arena = { Name: 'trail-test', TID: '', Map: '', displayName: 'Trail test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 31 }, () => '.'.repeat(31)) };

test('trail creation agrees with all42 original ARM64 selections, including empty normal resources and unknown words', () => {
  assert.deepEqual(FIXTURE.build, PROJECTILE_TRAIL_SOURCE.build);
  for (const sample of FIXTURE.selections as { row: Row; state: number; created: string[] }[]) {
    assert.deepEqual(nativeProjectileTrails(sample.row, sample.state).map(p => p.name), sample.created, JSON.stringify(sample));
  }
});

test('both Pearl states add to the supplied dummy; Piper state2 has no second resource', () => {
  const row = FIXTURE.selections.find((s: { row: Row }) => s.row.SpecialTrailEffect === 'cooker_def_atk_trail_fire').row;
  assert.deepEqual(nativeProjectileTrails(row, 1), [{ slot: 'normal', name: 'dummy_effect' }, { slot: 'special', name: 'cooker_def_atk_trail_fire' }]);
  assert.deepEqual(nativeProjectileTrails(row, 2), [{ slot: 'normal', name: 'dummy_effect' }, { slot: 'special', name: 'cooker_def_atk_trail_heal' }]);
  const piper = FIXTURE.selections.find((s: { row: Row }) => s.row.SpecialTrailEffect === 'sniper_trail_special').row;
  assert.equal(nativeProjectileTrails(piper, 2).length, 1);
});

test('a partial/corrupt state is rejected before either effect is selected', () => {
  for (const state of [NaN, Infinity, -1, 0.5, 0x100000000, undefined, null, '1']) {
    assert.throws(() => nativeProjectileTrails({ TrailEffect: 'normal' }, state as number), /Invalid projectile trail state word/);
  }
  assert.throws(() => nativeProjectileTrails({ TrailEffect: 'normal', SpecialTrailEffect: null } as unknown as Row, 1), /Invalid projectile trail resource/);
});

test('actual normal Pearl/Piper attacks initialize the source zero state without inferring a gadget from damage or elapsed time', () => {
  for (const id of ['pearl', 'piper']) {
    const m = new Match(DATA, ARENA, id, 'Normal', 72);
    for (const f of m.fighters) Object.assign(f, { x: 2, y: 2, cooldown: 9999, nextThink: Infinity, hp: 100000, maxHp: 100000, shield: 0 });
    Object.assign(m.player, { x: 10, y: 20, cooldown: 0 });
    m.attack(m.player, { x: 20, y: 20 }, false);
    m.step(1 / 60);
    assert.ok(m.bullets.length > 0);
    for (const b of m.bullets) assert.equal(b.specialTrailState, PROJECTILE_TRAIL_SOURCE.state.normal);
  }
});
