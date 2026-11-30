import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {nativeSummonSine, summonAttackOffset} from '../../../src/game/combat/summon-source';
import {validateSummonEffects, type EffectManifest} from '../../../src/render/effects/effects-source';
import {Match} from '../../../src/game/core/match';
import type {Arena, GameData} from '../../../src/game/core/types';

const DATA: GameData = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const FX: EffectManifest = JSON.parse(readFileSync(new URL('../../../public/assets/effects/manifest.json', import.meta.url), 'utf8'));
const FIXTURES = JSON.parse(readFileSync(new URL('../../../../research/native/summon-effects/native-fixtures.json', import.meta.url), 'utf8'));
const ARENA: Arena = {Name: 'summon-source-test', TID: '', Map: '', displayName: 'Summon source test', LocationTheme: 'Default', GameModeVariation: 'GemGrab', rows: Array.from({length: 31}, () => '.'.repeat(31))};

test('summon attack effect offsets match thirty original ARM64 executions, including signed degree wrapping', () => {
  assert.equal(FIXTURES.nativeCodePatched, false); assert.equal(FIXTURES.attackOffsets.length, 30);
  for (const sample of FIXTURES.attackOffsets) assert.deepEqual(summonAttackOffset(sample.degrees, DATA.pets.find(p => p.id === sample.kind)!.character), {x: sample.x, y: sample.y});
  assert.equal(nativeSummonSine(-90), -1024); assert.throws(() => nativeSummonSine(NaN));
});
test('summon FX guards reject source drift and missing effects before resource acquisition commits', () => {
  validateSummonEffects(FX, DATA);
  const altered = structuredClone(FX); altered.summons!.bear.SpawnEffect = 'spawnturret';
  assert.throws(() => validateSummonEffects(altered, DATA), /binding changed/);
  const missing = structuredClone(FX); delete missing.effects.spawnturret;
  assert.throws(() => validateSummonEffects(missing, DATA), /source missing/);
  const foreign = structuredClone(DATA); foreign.build.version = 'unknown';
  assert.throws(() => new Match(foreign, ARENA, 'jessie', 'Normal'), /different APK/);
});
test('actual turret attacks travel through the shared projectile integrator; source lifecycle FX are emitted once', () => {
  const match = new Match(DATA, ARENA, 'jessie', 'Normal', 3), owner = match.player;
  owner.cooldown = 0; owner.superCharge = 1; match.attack(owner, owner, true);
  match['burstStep'](owner, .05);
  match['stepBullets'](match.bullets[0].flightDuration);
  const pet = match.pets[0], target = match.fighters.find(f => f.team !== pet.team)!;
  for (const other of match.fighters) if (other.team !== pet.team && other !== target) other.hp = 0;
  Object.assign(target, {x: pet.x + .5, y: pet.y, hp: 10000, maxHp: 10000, shield: 0}); pet.cooldown = 0;
  match['stepPets'](.05);
  assert.equal(target.hp, 10000); assert.equal(match.bullets.length, 1);
  const bullet = match.bullets[0]; assert.equal(bullet.source.Name, 'MechanicTurretProjectile');
  assert.equal(bullet.owner, owner.id); assert.equal(bullet.originHeight, 220 / 300);
  assert.equal(Math.hypot(bullet.vx, bullet.vy), 3478 / 300);
  match['stepBullets'](.05); assert.equal(target.hp, 9700); assert.equal(match.bullets.length, 0);
  assert.deepEqual(match.events.filter(e => e.visual?.kind === 'summon').map(e => e.visual!.trigger), ['SpawnEffect', 'AutoAttackStartEffect']);
  match['damagePet'](pet, 1); match['damagePet'](pet, pet.hp); match['damagePet'](pet, 1);
  assert.equal(match.events.filter(e => e.visual?.kind === 'summon' && e.visual.trigger === 'DeathEffect').length, 1);
  assert.equal(match.events.filter(e => e.visual?.kind === 'summon' && e.visual.trigger === 'TakeDamageEffect').length, 2);
  assert.equal(match.events.filter(e => e.type === 'shot').length, 1, 'only the owner cast emits the attack shot; turret attacks retain source lifecycle effects');
});
