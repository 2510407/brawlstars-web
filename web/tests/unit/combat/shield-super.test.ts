import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shieldSuperPlan } from '../../../src/game/combat/shield-super';
import type { BrawlerData, GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const rosa = () => DATA.roster.find((brawler) => brawler.id === 'rosa')!;

test('Rosa shield plan reads only the pinned native skill row', () => {
  const plan = shieldSuperPlan(DATA, rosa());
  assert.ok(plan);
  assert.equal(plan.skill.Name, 'RosaUlti');
  assert.equal(plan.active, 4);
  assert.equal(plan.cooldown, 0.05);
  assert.equal(plan.percent, 70);
});

test('other brawlers have no Rosa shield plan', () => {
  const other = DATA.roster.find((brawler) => brawler.id === 'spike')!;
  assert.equal(shieldSuperPlan(DATA, other), null);
});

test('Rosa source build, identity, and each contract field are checked before returning a plan', () => {
  const changedBuild = { ...DATA, build: { ...DATA.build, sha: 'changed' } };
  assert.throws(() => shieldSuperPlan(changedBuild, rosa()), /build mismatch/);

  const changedIdentity = { ...rosa(), character: { ...rosa().character, UltimateSkill: 'OtherSkill' } } as BrawlerData;
  assert.throws(() => shieldSuperPlan(DATA, changedIdentity), /character binding mismatch/);

  for (const field of ['Name', 'BehaviorType', 'EquipType', 'ActiveTime', 'Cooldown', 'MsBetweenAttacks'] as const) {
    const changed = { ...rosa(), super: { ...rosa().super, [field]: 'drifted' } } as BrawlerData;
    assert.throws(() => shieldSuperPlan(DATA, changed), /source row mismatch/);
  }
});
