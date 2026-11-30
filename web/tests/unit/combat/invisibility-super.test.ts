import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { invisibilitySuperPlan } from '../../../src/game/combat/invisibility-super';
import type { BrawlerData, GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const leon = () => DATA.roster.find((brawler) => brawler.id === 'leon')!;

test("Leon invisibility plan reads the pinned NinjaUlti source row", () => {
  const plan = invisibilitySuperPlan(DATA, leon());
  assert.ok(plan);
  assert.equal(plan.skill.Name, 'NinjaUlti');
  assert.equal(plan.active, 6);
  assert.equal(plan.cooldown, 0.05);
  assert.equal(plan.breakOnAttack, true);
  assert.equal(plan.seeDistanceSourceUnits, 1200);
});

test('other brawlers have no Leon invisibility plan', () => {
  const other = DATA.roster.find((brawler) => brawler.id === 'spike')!;
  assert.equal(invisibilitySuperPlan(DATA, other), null);
});

test('Leon source build, character binding, and each skill field are checked', () => {
  const changedBuild = { ...DATA, build: { ...DATA.build, sha: 'changed' } };
  assert.throws(() => invisibilitySuperPlan(changedBuild, leon()), /build mismatch/);

  for (const field of ['Name', 'ItemName', 'UltimateSkill'] as const) {
    const changed = { ...leon(), character: { ...leon().character, [field]: 'drifted' } } as BrawlerData;
    assert.throws(() => invisibilitySuperPlan(DATA, changed), /character binding mismatch/);
  }

  for (const field of ['Name', 'BehaviorType', 'EquipType', 'ActiveTime', 'Cooldown', 'BreakInvisibilityOnAttack', 'SeeInvisibilityDistance'] as const) {
    const changed = { ...leon(), super: { ...leon().super, [field]: 'drifted' } } as BrawlerData;
    assert.throws(() => invisibilitySuperPlan(DATA, changed), /source row mismatch/);
  }
});
