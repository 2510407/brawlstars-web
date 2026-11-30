import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EVENT_MODIFIER_VALUES, eventModifierRules, modifierSuperChargeInput } from '../../../src/game/modes/event-modifiers';
import { Match } from '../../../src/game/core/match';
import { MOVEMENT_CHARGE, normalSuperChargeUnits } from '../../../src/game/combat/movement-charge';
import { MapArchive, MapMakerSession, mapMakerGame, type MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';
import type { Arena, GameData, InputState } from '../../../src/game/core/types';

const GAME = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: Arena = { Name: 'modifier-charge-test', Map: '', displayName: 'Modifier charge', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 80 }, () => '.'.repeat(80)) };
const INPUT: InputState = { move: { x: 1, y: 0 }, aim: null, shoot: false, super: false, auto: false };
function match(id: string, indices: readonly number[] = []) {
  const result = new Match(GAME, { ...ARENA, modifierIndices: indices }, id, 'Normal', 6);
  for (const fighter of result.fighters) { fighter.cooldown = 99999; fighter.nextThink = Infinity; fighter.path = []; }
  return result;
}

test('charge globals are the two fields measured by the original loader window', () => {
  const proof = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-modifiers-inputs/super-charge-source/loader-native-results.json', import.meta.url), 'utf8'));
  const csv = readFileSync(new URL('../../../../research/native/mapmaker-modifiers-inputs/super-charge-source/globals.csv', import.meta.url));
  assert.equal(proof.status, 'passed-bounded-two-field-loader');
  assert.equal(proof.nativeInstructionEvents, 28);
  assert.equal(proof.measured.MOD_FAST_ULTI_CHARGE_MUL, EVENT_MODIFIER_VALUES.fastSuperCharge.numerator);
  assert.equal(proof.measured.MOD_FAST_ULTI_CHARGE_DIV, EVENT_MODIFIER_VALUES.fastSuperCharge.denominator);
  assert.equal(createHash('sha256').update(csv).digest('hex'), EVENT_MODIFIER_VALUES.globalsCsvSha256);
  assert.deepEqual(proof.sourceRows.MOD_FAST_ULTI_CHARGE_MUL.NumberValue, '200');
  assert.deepEqual(proof.sourceRows.MOD_FAST_ULTI_CHARGE_DIV.NumberValue, '100');
});

test('modifier state snapshots source identity and leaves unported effects explicit', () => {
  const indices = [13, 14, 13, 51];
  const rules = eventModifierRules(GAME.build, indices);
  assert.equal(rules.fastSuperCharge, true);
  assert.deepEqual(rules.unresolved, [14, 51]);
  indices.splice(0);
  assert.equal(rules.fastSuperCharge, true);
  assert.deepEqual(rules.unresolved, [14, 51]);
  assert.throws(() => eventModifierRules({ ...GAME.build, sha: 'other' }, [13]), /different APK/);
  for (const index of [NaN, Infinity, 1.5, 0x80000000]) assert.throws(() => eventModifierRules(GAME.build, [index]), /int32/);
  for (const amount of [NaN, Infinity, .5, 0x80000000]) assert.throws(() => modifierSuperChargeInput(amount, true), /int32/);
});

test('the regular-context port matches the original consumer for every recorded input in its scope', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-modifiers-inputs/super-charge-oracle/oracle-results.json', import.meta.url), 'utf8'));
  const capture = readFileSync(new URL('../../../../research/native/mapmaker-modifiers-inputs/combat-charge-captures.json', import.meta.url));
  assert.equal(createHash('sha256').update(capture).digest('hex'), oracle.source.captureSha256);
  assert.equal(oracle.cases.length, 32);
  assert.ok(oracle.nativeInstructionEvents > 1000);
  assert.equal(oracle.source.globalsSha256, EVENT_MODIFIER_VALUES.globalsCsvSha256);
  let compared = 0;
  for (const row of oracle.cases) {
    assert.equal(row.returnPC, '0x73000000');
    const input = row.input;
    if (!row.final || input.boss || input.coop || input.gearPercent || input.suppression35) continue;
    const actual = modifierSuperChargeInput(input.a2, input.modifierIds.includes(13));
    assert.equal(actual, row.final.charge, row.name);
    compared++;
  }
  assert.equal(compared, 18);
});

test('real normal and Super damage scale the input before character rounding, without increasing HP damage', () => {
  for (const ultimate of [false, true]) {
    for (const amount of [1, 7, 101, 280]) {
      const normal = match('pearl'), fast = match('pearl', [13]);
      for (const result of [normal, fast]) {
        const victim = result.fighters[3]; victim.shield = 0; victim.hp = victim.maxHp = 100000;
        result.damage(victim, amount, result.player.id, ultimate);
        assert.equal(victim.hp, 100000 - amount, 'Super charge must not double damage');
      }
      const multiplier = Number(fast.player.brawler.character[ultimate ? 'UltiChargeUltiMul' : 'UltiChargeMul']);
      assert.equal(normal.player.superCharge, normalSuperChargeUnits(amount, multiplier) / MOVEMENT_CHARGE.chargeCapacity);
      assert.equal(fast.player.superCharge, normalSuperChargeUnits(amount * 2, multiplier) / MOVEMENT_CHARGE.chargeCapacity);
    }
  }
  const tiny = match('pearl', [13]), victim = tiny.fighters[3]; victim.shield = 0;
  tiny.damage(victim, 1, tiny.player.id);
  assert.equal(tiny.player.superCharge, 1 / 4000, 'doubling an already rounded zero would incorrectly stay zero');
  assert.deepEqual([...tiny.unresolvedEffects], []);
});

test('source movement traits also traverse the modifier and preserve movement and charge capacity', () => {
  for (const id of ['max', 'bolt']) {
    const normal = match(id), fast = match(id, [13]);
    for (let i = 0; i < 120; i++) { normal.step(1 / 60, INPUT); fast.step(1 / 60, INPUT); }
    assert.ok(normal.player.superCharge > 0);
    assert.equal(fast.player.superCharge, normal.player.superCharge * 2);
    assert.equal(fast.player.x, normal.player.x); assert.equal(fast.player.y, normal.player.y);
    fast.player.superCharge = .99975;
    for (let i = 0; i < 12; i++) fast.step(1 / 60, INPUT);
    assert.equal(fast.player.superCharge, 1);
  }
});

test('the battle modifier applies to both teams and keeps shield rejection and the Super cap', () => {
  const result = match('pearl', [13]);
  for (const attacker of [result.player, result.fighters[3]]) {
    const victim = result.fighters.find(row => row.team !== attacker.team)!;
    victim.hp = victim.maxHp = 100000; victim.shield = 1; attacker.superCharge = 0;
    result.damage(victim, 280, attacker.id);
    assert.equal(attacker.superCharge, 0, 'a shielded hit must not charge Super');
    assert.equal(victim.hp, 100000);
    victim.shield = 0;
    result.damage(victim, 280, attacker.id);
    assert.equal(attacker.superCharge, normalSuperChargeUnits(560, Number(attacker.brawler.character.UltiChargeMul)) / 4000);
    assert.equal(victim.hp, 99720);
    attacker.superCharge = .99975;
    result.damage(victim, 280, attacker.id);
    assert.equal(attacker.superCharge, 1);
  }
});

test('an archived Map Maker choice reaches an actual match and stays isolated from archive writes', () => {
  const catalogue = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-local/source-catalogue.json', import.meta.url), 'utf8')) as MapMakerCatalogue;
  const published = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
  const game = mapMakerGame(GAME, catalogue, published.environment);
  const environment = catalogue.environments[0];
  const bytes = JSON.stringify({ version: 2, build: game.build.sha, templates: catalogue.source.csvSha256['csv_logic/map_templates.csv'],
    records: [{ id: 'charge-fixture', name: 'Charge', environment: environment.key, rows: catalogue.templates[environment.template].rows, modifiers: [13] }] });
  let writes = 0;
  const storage = { getItem: () => bytes, setItem: () => { writes++; } };
  const archive = new MapArchive(game, catalogue, storage), session = new MapMakerSession(game, catalogue, archive);
  session.open(archive.maps[0]);
  const fast = new Match(game, session.arena(), 'pearl', 'Normal', 6);
  session.toggleModifier(13);
  const normal = new Match(game, session.arena(), 'pearl', 'Normal', 6);
  for (const result of [normal, fast]) { result.fighters[3].shield = 0; result.damage(result.fighters[3], 1, result.player.id); }
  assert.equal(normal.player.superCharge, 0);
  assert.equal(fast.player.superCharge, 1 / 4000);
  assert.equal(writes, 0); assert.equal(storage.getItem(), bytes);
});
