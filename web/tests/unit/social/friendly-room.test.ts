import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import type { GameData, Mode } from '../../../src/game/core/types';
import { createFriendlyRoom, friendlyPlan, setFriendlyBrawler, setFriendlyMap } from '../../../src/platform/social/friendly-room';
import { ProfileStore, type Profile } from '../../../src/platform/profile/profile';

const here = fileURLToPath(new URL("../../", import.meta.url));
const game = JSON.parse(readFileSync(join(here, '..', 'public', 'assets', 'game-data.json'), 'utf8')) as GameData;
const supportedModes: readonly Mode[] = ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'];

function profile(overrides: Partial<Profile> = {}): Profile {
  return { ...new ProfileStore().value, ...overrides };
}

test('initial room keeps valid profile map, brawler and difficulty selections', () => {
  const arena = game.maps.find(candidate => candidate.GameModeVariation === 'Bounty');
  const brawler = game.roster.find(candidate => candidate.id !== 'shelly');
  assert.ok(arena);
  assert.ok(brawler);
  const source = profile({ arena: arena.Name, selected: brawler.id, difficulty: 'Hard' });
  const before = structuredClone(source);

  const room = createFriendlyRoom(game, source);

  assert.deepEqual(room, { arenaName: arena.Name, brawlerId: brawler.id, difficulty: 'Hard' });
  assert.equal(Object.isFrozen(room), true);
  assert.deepEqual(source, before);
});

test('invalid or absent profile selections fall back to real catalogue defaults', () => {
  const firstGemGrab = game.maps.find(candidate => candidate.GameModeVariation === 'GemGrab');
  const shotgunGirl = game.roster.find(candidate => candidate.character.Name === 'ShotgunGirl');
  assert.ok(firstGemGrab);
  assert.ok(shotgunGirl);

  const fallback = createFriendlyRoom(game, profile({ arena: 'missing-map', selected: 'missing-brawler', difficulty: 'invalid' as Profile['difficulty'] }));
  assert.deepEqual(fallback, { arenaName: firstGemGrab.Name, brawlerId: shotgunGirl.id, difficulty: 'Normal' });

  const absent = createFriendlyRoom(game, profile({ arena: '', selected: '' }));
  assert.deepEqual(absent, { arenaName: firstGemGrab.Name, brawlerId: shotgunGirl.id, difficulty: 'Normal' });
});

test('each supported mode has a real map and produces a friendly, unranked plan', () => {
  const modesInCatalogue = new Set(game.maps.map(arena => arena.GameModeVariation));
  assert.deepEqual([...modesInCatalogue].sort(), [...supportedModes].sort());

  for (const mode of supportedModes) {
    const arena = game.maps.find(candidate => candidate.GameModeVariation === mode);
    assert.ok(arena, `expected a real ${mode} map`);
    const room = setFriendlyMap(createFriendlyRoom(game, profile()), game, arena.Name);
    const plan = friendlyPlan(room, game);

    assert.equal(plan.arena.Name, arena.Name);
    assert.equal(plan.arena.GameModeVariation, mode);
    assert.equal(plan.kind, 'friendly');
    assert.equal(plan.ranked, false);
    assert.equal(plan.difficulty, 'Normal');
  }
});

test('explicit invalid map and brawler changes are rejected without changing the room', () => {
  const room = createFriendlyRoom(game, profile());
  const before = structuredClone(room);
  assert.throws(() => setFriendlyMap(room, game, 'not-a-catalogue-map'), /Unknown or unsupported friendly arena/);
  assert.throws(() => setFriendlyBrawler(room, game, 'not-a-catalogue-brawler'), /Unknown friendly brawler/);
  assert.deepEqual(room, before);
  assert.throws(() => friendlyPlan({ ...room, difficulty: 'Impossible' as Profile['difficulty'] }, game), /difficulty is invalid/);
});

test('setters return frozen snapshots and leave prior snapshots unchanged', () => {
  const firstArena = game.maps.find(candidate => candidate.GameModeVariation === 'GemGrab');
  const nextArena = game.maps.find(candidate => candidate.GameModeVariation === 'Showdown');
  const nextBrawler = game.roster.find(candidate => candidate.id !== 'shelly');
  assert.ok(firstArena);
  assert.ok(nextArena);
  assert.ok(nextBrawler);
  const original = createFriendlyRoom(game, profile({ arena: firstArena.Name }));
  const originalValue = structuredClone(original);
  const mapped = setFriendlyMap(original, game, nextArena.Name);
  const mappedValue = structuredClone(mapped);
  const selected = setFriendlyBrawler(mapped, game, nextBrawler.id);

  assert.deepEqual(original, originalValue);
  assert.deepEqual(mapped, mappedValue);
  assert.equal(Object.isFrozen(original), true);
  assert.equal(Object.isFrozen(mapped), true);
  assert.equal(Object.isFrozen(selected), true);
  assert.deepEqual(selected, { arenaName: nextArena.Name, brawlerId: nextBrawler.id, difficulty: original.difficulty });
});

test('editing plan arena rows or nested brawler weapon cannot mutate game, room or profile', () => {
  const store = new ProfileStore();
  const arena = game.maps.find(candidate => candidate.GameModeVariation === 'GemGrab');
  const brawler = game.roster.find(candidate => candidate.id === store.value.selected);
  assert.ok(arena);
  assert.ok(brawler);
  store.value.arena = arena.Name;
  const room = createFriendlyRoom(game, store.value);
  const profileBefore = structuredClone(store.value);
  const roomBefore = structuredClone(room);
  const rowsBefore = [...arena.rows];
  const weaponKey = Object.keys(brawler.weapon)[0];
  assert.ok(weaponKey, 'source brawler weapon should have fields');
  const weaponValue = brawler.weapon[weaponKey];
  const plan = friendlyPlan(room, game);

  plan.arena.rows[0] = 'edited-plan-row';
  plan.brawler.weapon[weaponKey] = 'edited-plan-weapon';

  assert.deepEqual(arena.rows, rowsBefore);
  assert.equal(brawler.weapon[weaponKey], weaponValue);
  assert.deepEqual(room, roomBefore);
  assert.deepEqual(store.value, profileBefore);
});

test('plan creation rejects map or brawler selections removed from the current catalogue', () => {
  const room = createFriendlyRoom(game, profile());
  const withoutMap: GameData = { ...game, maps: game.maps.filter(arena => arena.Name !== room.arenaName) };
  const withoutBrawler: GameData = { ...game, roster: game.roster.filter(brawler => brawler.id !== room.brawlerId) };

  assert.throws(() => friendlyPlan(room, withoutMap), /arena is no longer available/);
  assert.throws(() => friendlyPlan(room, withoutBrawler), /brawler is no longer available/);
});
