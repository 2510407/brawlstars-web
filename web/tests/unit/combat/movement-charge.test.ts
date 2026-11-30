import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { advanceMovementCharge, movementChargeOrigin, movementChargeParameters, nativeMovementCharge, normalSuperChargeUnits, MOVEMENT_CHARGE } from '../../../src/game/combat/movement-charge';
import { Match } from '../../../src/game/core/match';
import type { Arena, GameData, InputState } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const FIXTURE = JSON.parse(readFileSync(new URL('../../../../research/native/movement-charge/native-fixtures.json', import.meta.url), 'utf8'));
const ARENA: Arena = { Name: 'movement-charge-test', TID: '', Map: '', displayName: 'Movement charge test', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 80 }, () => '.'.repeat(80)) };
const INPUT: InputState = { move: { x: 1, y: 0 }, aim: null, shoot: false, super: false, auto: false };
function match(id: string) {
  const m = new Match(DATA, ARENA, id, 'Normal', 6);
  for (const f of m.fighters) { f.cooldown = 99999; f.nextThink = Infinity; f.path = []; }
  return m;
}

test('movement carry and quotient match all132 unpatched native arithmetic executions', () => {
  for (const r of FIXTURE.cases) {
    const actual = nativeMovementCharge(r.dx, r.dy, r.before, { distanceUnits: r.divisor, chargeUnits: r.units });
    assert.equal(actual.remainder, r.after);
    assert.equal(actual.units, r.calls[0]?.units ?? 0);
  }
  for (const r of FIXTURE.counters) {
    const units = r.reason === 5 ? r.units : normalSuperChargeUnits(r.units, r.multiplier);
    assert.equal(Math.min(1, (r.before + units) / MOVEMENT_CHARGE.chargeCapacity), r.after / r.capacity);
  }
});

test('only the two source bindings participate and malformed identity/state is rejected', () => {
  for (const b of DATA.roster) assert.equal(movementChargeParameters(DATA.build, b) !== null, ['max', 'bolt'].includes(b.id));
  const max = DATA.roster.find(b => b.id === 'max')!;
  assert.throws(() => movementChargeParameters({ ...DATA.build, sha: 'changed' }, max), /different APK/);
  assert.throws(() => movementChargeParameters(DATA.build, { ...max, character: { ...max.character, Traits: '' } }), /binding mismatch/);
  const p = { distanceUnits: 18, chargeUnits: 1 };
  for (const args of [[NaN, 0, 0], [1, 1, -1], [1, 1, 18], [1e9, 0, 0]]) assert.throws(() => nativeMovementCharge(args[0], args[1], args[2], p), /snapshot|overflow/);
  assert.throws(() => advanceMovementCharge(movementChargeOrigin({ x: 0, y: 0 }), { x: Infinity, y: 0 }, .05, p), /origin/);
  assert.throws(() => advanceMovementCharge({ x: 0, y: 0, remainder: 0, elapsed: 1 }, { x: 0, y: 0 }, .05, p), /clock/);
});

test('normal movement charges actual Max/Bolt fighters; idle, blocked and other fighters gain nothing', () => {
  for (const id of ['max', 'bolt', 'shelly']) {
    const m = match(id), start = { ...m.player };
    for (let i = 0; i < 120; i++) m.step(1 / 60, INPUT);
    assert.ok(m.player.x > start.x);
    assert.equal(m.player.superCharge > 0, id !== 'shelly');
    const before = m.player.superCharge;
    for (let i = 0; i < 120; i++) m.step(1 / 60);
    assert.equal(m.player.superCharge, before);
    assert.deepEqual([...m.unresolvedEffects].filter(v => v.startsWith('movement-charge:')), []);
  }
  const blocked = match('max');Object.assign(blocked.player, { x: blocked.grid.width - .49, y: 10 });
  (blocked as unknown as { movementCharges: Map<number, unknown> }).movementCharges.clear();blocked.step(0);
  const before = blocked.player.superCharge;
  for (let i = 0; i < 120; i++) blocked.step(1 / 60, INPUT);
  assert.equal(blocked.player.superCharge, before);
});

test('sampled movement carries small distances across frames, caps charge and resets the origin across respawn', () => {
  const m = match('max');m.player.superCharge = .99975;
  for (let i = 0; i < 12; i++) m.step(1 / 60, INPUT);
  assert.equal(m.player.superCharge, 1);
  const before = m.player.superCharge;m.player.hp = 0;m.player.respawn = .01;
  m.step(.02);assert.ok(m.player.hp > 0);m.step(.05);
  assert.equal(m.player.superCharge, before);
  const p = { distanceUnits: 18, chargeUnits: 1 };let state = movementChargeOrigin({ x: 0, y: 0 }), units = 0;
  for (let i = 1; i <= 60; i++) { const next = advanceMovementCharge(state, { x: i / 300, y: 0 }, 1 / 60, p);units += next.units;state = next; }
  assert.equal(units, 3);assert.equal(state.remainder, 6);
});

test('real damage uses the source4000-point capacity and integer normal/Super multipliers', () => {
  const m = match('pearl'), victim = m.fighters[3];victim.shield = 0;victim.hp = victim.maxHp = 100000;
  m.damage(victim, 280, m.player.id);
  assert.equal(m.player.superCharge, Math.trunc(280 * 93 / 100) / 4000);
  const first = m.player.superCharge;m.damage(victim, 280, m.player.id, true);
  assert.equal(m.player.superCharge, first + normalSuperChargeUnits(280, Number(m.player.brawler.character.UltiChargeUltiMul)) / 4000);
  assert.throws(() => normalSuperChargeUnits(NaN, 100), /snapshot/);
});
