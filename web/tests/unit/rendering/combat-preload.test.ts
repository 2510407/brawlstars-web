import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { requiredCombatSummons } from '../../../src/render/combat/combat-preload';
import { withCannonSource } from '../../../src/game/combat/cannon-source';
import type { Match } from '../../../src/game/core/match';
import type { GameData } from '../../../src/game/core/types';

const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const snapshot = (...ids: string[]) => ({ data, fighters: ids.map(id => ({ brawler: data.roster.find(row => row.id === id)! })) }) as Pick<Match, 'data' | 'fighters'>;

test('Shelly Training does not acquire unrelated summon models', () => {
  assert.deepEqual(requiredCombatSummons(snapshot('shelly')), []);
});

test('source summon skills retain their actor dependencies and deduplicate owners', () => {
  assert.deepEqual(requiredCombatSummons(snapshot('nita', 'nita')), ['bear']);
  assert.deepEqual(requiredCombatSummons(snapshot('jessie')), ['turret']);
  assert.deepEqual(requiredCombatSummons(snapshot('nita', 'jessie')), ['bear', 'turret']);
});

test('Penny cannon stays on its standalone acquisition path after effective source registration', () => {
  const actor = JSON.parse(readFileSync(new URL('../../../public/assets/native/penny_cannon_runtime/standalone-actor-manifest.json', import.meta.url), 'utf8')).actors.ArtilleryDudeTurret;
  const source = { ...actor, ...actor.sourceRows };
  const effective = withCannonSource(data, source);
  const penny = { data: effective, fighters: [{ brawler: effective.roster.find(row => row.id === 'penny')! }] } as Pick<Match, 'data' | 'fighters'>;

  assert.equal(effective.pets.at(-1)?.id, 'cannon');
  assert.deepEqual(requiredCombatSummons(penny), []);
});

test('only projectile skills with one source spawn request catalogue summon models', () => {
  const shelly = data.roster.find(row => row.id === 'shelly')!;
  const nita = data.roster.find(row => row.id === 'nita')!;
  const nonSummoning = { ...nita.weapon, NumSpawns: '2' };
  const projectileless = { ...nita.super, Projectiles: '' };
  const match = { data, fighters: [{ brawler: { ...shelly, weapon: nonSummoning, super: projectileless } }] } as unknown as Pick<Match, 'data' | 'fighters'>;
  assert.deepEqual(requiredCombatSummons(match), []);
});
