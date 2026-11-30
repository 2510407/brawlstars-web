import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Match } from '../../../src/game/core/match';
import { withCannonSource } from '../../../src/game/combat/cannon-source';
import type { Arena, GameData } from '../../../src/game/core/types';

const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const sourceActor = JSON.parse(readFileSync(new URL('../../../public/assets/native/penny_cannon_runtime/standalone-actor-manifest.json', import.meta.url), 'utf8')).actors.ArtilleryDudeTurret;
const source = { ...sourceActor, ...sourceActor.sourceRows };
const arena: Arena = { Name: 'cannon-delivery', TID: '', Map: '', displayName: 'Cannon delivery', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 31 }, () => '.'.repeat(31)) };

function fixture() {
  const match = new Match(withCannonSource(base, source), arena, 'penny', 'Normal', 71);
  for (const f of match.fighters) Object.assign(f, { x: 2, y: 2, hp: f.team === match.player.team ? f.hp : 0, cooldown: 9999, nextThink: Infinity, shield: 0 });
  Object.assign(match.player, { x: 10, y: 20, cooldown: 0, superCharge: 1 });
  return match;
}

test('the acquired cannon source supplements only a match-local view and rejects drift', () => {
  const original = JSON.stringify(base), view = withCannonSource(base, source);
  assert.notEqual(view, base); assert.notEqual(view.pets, base.pets);
  assert.equal(view.pets.length, base.pets.length + 1);
  assert.equal(view.pets.at(-1)!.character, base.schemas!.characters.ArtilleryDudeTurret);
  assert.equal(withCannonSource(view, source), view);
  assert.equal(JSON.stringify(base), original);
  assert.throws(() => withCannonSource(base, { ...source, model: '/guessed.glb' }), /source does not match/);
  assert.throws(() => withCannonSource(base, { ...source, character: { ...source.character, Hitpoints: '99999' } }), /source does not match/);
  assert.throws(() => withCannonSource({ ...base, schemas: undefined }, source), /source does not match/);
});

test('Penny delivers the source cannon at the throw destination and replaces it only on the next landing', () => {
  const m = fixture(), p = m.player, aim = { x: 10, y: 16 };
  const cast = () => {
    Object.assign(p, { cooldown: 0, superCharge: 1 });
    assert.equal(m.attack(p, aim, true), true); m['burstStep'](p, .05);
    return m.bullets.at(-1)!;
  };
  const first = cast();
  assert.equal(first.summon?.kind, 'cannon'); assert.equal(m.pets.length, 0);
  m['stepBullets'](first.flightDuration / 2); assert.equal(m.pets.length, 0);
  m['stepBullets'](first.flightDuration / 2); assert.equal(m.pets.length, 1);
  const previous = m.pets[0];
  assert.equal(previous.hp, Number(source.character.Hitpoints));
  assert.equal(previous.owner, p.id); assert.equal(previous.team, p.team);
  assert.deepEqual({ x: previous.x, y: previous.y }, { x: 10.5, y: 16.5 });
  const second = cast(); assert.ok(previous.hp > 0);
  m['stepBullets'](second.flightDuration); assert.equal(previous.hp, 0);
  assert.equal(m.pets.filter(pet => pet.hp > 0).length, 1);
});

test('the cannon lobs across a wall to the target distance using its source constant flight time', () => {
  const m = fixture(), p = m.player;
  const enemy = m.fighters.find(f => f.team !== p.team)!;
  Object.assign(enemy, { x: 10.5, y: 11.5, hp: enemy.maxHp });
  m.pets.push({ id: 999, owner: p.id, team: p.team, kind: 'cannon', x: 10.5, y: 16.5, hp: 3400, maxHp: 3400, cooldown: 0, path: [], nextThink: Infinity, angle: 0, moving: false, attackSequence: 0 });
  m.grid.cells[14].fill('M');
  assert.equal(m.grid.lineClear(m.pets[0], enemy), false);
  m['stepPets'](.05);
  assert.equal(m.bullets.length, 1);
  const bullet = m.bullets[0];
  assert.equal(bullet.source.Name, 'ArtilleryDudeTurretProjectile');
  assert.deepEqual(bullet.aim, { x: enemy.x, y: enemy.y });
  assert.equal(bullet.maxDistance, 5); assert.equal(bullet.flightDuration, 1.2);
  assert.equal(m.pets[0].cooldown, 3.3);
  m['stepBullets'](.6); assert.equal(m.bullets.length, 1);
  assert.equal(m.grid.cells[14][10], 'M');
  m['stepBullets'](.6); assert.equal(m.bullets.length, 0);
  assert.ok(m.areas.some(area => area.source.Name === 'ArtilleryDudeTurretExplosion'));
  assert.ok(m.areas.some(area => area.source.Name === 'BurnUlti'));
  assert.equal(m.grid.cells[14][10], 'M');
});
