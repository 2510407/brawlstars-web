import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group, PerspectiveCamera } from 'three';
import { CANNON_FLIGHT_SOURCE, cannonProjectileHeightTiles, nativeConstantFlight } from '../../../src/game/combat/projectile-flight';
import { Match } from '../../../src/game/core/match';
import { ProjectileGraphics } from '../../../src/render/combat/projectiles';
import type { Bullet, GameData, Row } from '../../../src/game/core/types';
import type { ModelLibrary } from '../../../src/render/actors/models';

const native = JSON.parse(readFileSync(new URL('../../../../research/native/combat-summons/penny-projectile-flight-native/oracle/results.json', import.meta.url), 'utf8'));

function cannonBullet(overrides: Partial<Bullet> = {}): Bullet {
  return {
    id: 1, owner: 1, team: 0, x: 0, y: 0, vx: 0, vy: 0, remaining: 10, maxDistance: 10,
    radius: 0, damage: 1, super: false, kind: 'test', hit: new Set(), bounces: 0,
    piercing: false, breakWalls: false, aim: { x: 1, y: 0 },
    source: { Name: CANNON_FLIGHT_SOURCE.projectile, Gravity: '90', Speed: '750', ConstantFlyTime: 'true', EarlyTicks: '1', BouncePercent: '', TravelType: '' },
    origin: { x: 0, y: 0 }, traveled: 0, age: 0, landed: false, chainDepth: 0,
    flightDuration: 1.2, specialTrailState: 0, originHeight: 0.5,
    ...overrides,
  };
}

test('production FF6098 port matches all captured ARM64 height and XY tuples', () => {
  assert.equal(native.status, 'passed');
  assert.equal(native.caseCount, 234);
  assert.equal(native.fixture.flightTicks, 24);
  for (const sample of native.cases) {
    const result = nativeConstantFlight({
      startX: 0, startY: 0, endX: sample.distance, endY: 0,
      startTick: 0, endTick: native.fixture.flightTicks, tick: sample.tick,
      initialZ: sample.initialZ, gravity: 90, speed: 750, constantFlyTime: true,
      travelType: 0, bouncePercent: 0, steerLifeTime: 0,
    });
    assert.deepEqual(result, {
      x: sample.outputXY[0], y: sample.outputXY[1], height: sample.returnedHeight,
    }, `tick=${sample.tick}, distance=${sample.distance}, initialZ=${sample.initialZ}`);
  }
});

test('the runtime adapter converts source cannon tiles and seconds into captured logic units and ticks', () => {
  for (const sample of native.cases.filter((sample: { tick: number }) => sample.tick < native.fixture.flightTicks)) {
    const height = cannonProjectileHeightTiles(cannonBullet({
      aim: { x: sample.distance / CANNON_FLIGHT_SOURCE.logicUnitsPerTile, y: 0 },
      age: sample.tick / CANNON_FLIGHT_SOURCE.ticksPerSecond,
      originHeight: sample.initialZ / CANNON_FLIGHT_SOURCE.logicUnitsPerTile,
    }));
    const nativeAtEarlyTick = nativeConstantFlight({
      startX: 0, startY: 0, endX: sample.distance, endY: 0,
      startTick: 0, endTick: native.fixture.flightTicks, tick: sample.tick + CANNON_FLIGHT_SOURCE.earlyTicks,
      initialZ: sample.initialZ, gravity: 90, speed: 750, constantFlyTime: true,
      travelType: 0, bouncePercent: 0, steerLifeTime: 0,
    });
    assert.equal(height, nativeAtEarlyTick!.height / CANNON_FLIGHT_SOURCE.logicUnitsPerTile,
      `ageTick=${sample.tick}, nativeTick=${sample.tick + CANNON_FLIGHT_SOURCE.earlyTicks}, distance=${sample.distance}, initialZ=${sample.initialZ}`);
  }
  assert.equal(cannonProjectileHeightTiles(cannonBullet({ age: 0 })),
    nativeConstantFlight({ startX: 0, startY: 0, endX: 300, endY: 0, startTick: 0, endTick: 24, tick: 1, initialZ: 150, gravity: 90, speed: 750, constantFlyTime: true, travelType: 0, bouncePercent: 0, steerLifeTime: 0 })!.height / 300,
    'age zero already uses native tick one for EarlyTicks=1');
});

test('the adapter accepts observed 60-tile map coordinates and rejects unsupported rows or values', () => {
  const highCoordinate = cannonProjectileHeightTiles(cannonBullet({
    origin: { x: 59, y: 59 }, aim: { x: 60, y: 59 }, age: 0.6,
  }));
  assert.notEqual(highCoordinate, null);
  assert.equal(cannonProjectileHeightTiles(cannonBullet({ source: { Name: 'OtherProjectile', Gravity: '90', Speed: '750', ConstantFlyTime: 'true' } })), null);
  assert.equal(cannonProjectileHeightTiles(cannonBullet({ source: { Name: CANNON_FLIGHT_SOURCE.projectile, Gravity: '90', Speed: '750', ConstantFlyTime: 'true', EarlyTicks: '0' } })), null);
  assert.equal(cannonProjectileHeightTiles(cannonBullet({ aim: { x: 61, y: 0 } })), null);
  assert.equal(cannonProjectileHeightTiles(cannonBullet({ flightDuration: 1.21 })), null);
  assert.equal(cannonProjectileHeightTiles(cannonBullet({ landed: true })), null);
});

test('real Match cannon bullets reach Three.js projectile roots at the source-derived height', t => {
  const data = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
  const cannonCharacter = data.schemas?.characters.ArtilleryDudeTurret;
  assert.ok(cannonCharacter, 'pinned game data contains the cannon character');
  data.pets.push({ id: 'cannon', character: cannonCharacter, model: '/assets/native/penny_cannon/model/penny-cannon.glb' });
  const arena = data.maps.find(map => map.Name === 'Gemgrab1');
  assert.ok(arena, 'pinned game data contains the Gem Grab test arena');
  const match = new Match(data, arena, 'penny', 'Easy', 0x701);

  const target = match.fighters.find(fighter => fighter.team === 1)!;
  for (const fighter of match.fighters) if (fighter.team === 1 && fighter.id !== target.id) fighter.hp = 0;
  target.x = 10; target.y = 10; target.nextThink = Number.POSITIVE_INFINITY;
  const cannon = {
    id: 900001, owner: match.player.id, team: match.player.team, kind: 'cannon' as const,
    x: 8, y: 10, hp: 3400, maxHp: 3400, cooldown: 0, path: [], nextThink: 0,
    angle: 0, moving: false, attackSequence: 0,
  };
  match.pets.push(cannon);
  match.step(0.05);
  assert.ok(match.bullets.some(bullet => bullet.source.Name === CANNON_FLIGHT_SOURCE.projectile),
    'source cannon auto attack emits its real configured projectile row');

  const graphics = new ProjectileGraphics({} as ModelLibrary);
  const internals = graphics as unknown as { instances: Map<number, { root: Group; graphic: { source: Row; blue: string; red: string; blueModel: string; redModel: string }; frame: number }> };
  const camera = new PerspectiveCamera();
  const observations: Array<{ age: number; renderedHeight: number; adaptedHeight: number; oldLocalArc: number }> = [];
  for (let frame = 0; frame < 8; frame++) {
    if (frame > 0) match.step(0.05);
    const bullets = match.bullets.filter(bullet => bullet.source.Name === CANNON_FLIGHT_SOURCE.projectile && !bullet.landed);
    for (const bullet of bullets) {
      let instance = internals.instances.get(bullet.id);
      if (!instance) {
        instance = { root: new Group(), graphic: { source: bullet.source, blue: '', red: '', blueModel: '', redModel: '' }, frame: -1 };
        internals.instances.set(bullet.id, instance);
      }
      const progress = Math.max(0, Math.min(1, bullet.traveled / bullet.maxDistance));
      const oldLocalArc = 0.5 + Math.sin(progress * Math.PI) * 3;
      instance.root.position.set(bullet.x, oldLocalArc, bullet.y);
      graphics.update(bullet, camera);
      const adaptedHeight = cannonProjectileHeightTiles(bullet);
      assert.ok(adaptedHeight !== null, 'in-map cannon bullet stays inside the supported native-input domain');
      assert.equal(instance.root.position.y, adaptedHeight, 'rendered projectile root uses the source-derived height');
      observations.push({ age: bullet.age, renderedHeight: instance.root.position.y, adaptedHeight, oldLocalArc });
    }
  }
  assert.ok(observations.length >= 8, 'multiple actual projectile render frames were observed');
  assert.ok(observations.some(sample => Math.abs(sample.renderedHeight - sample.oldLocalArc) > 0.25),
    'mid-flight rendered height replaces the previous local sinusoidal arc');
  t.diagnostic(JSON.stringify({
    source: CANNON_FLIGHT_SOURCE.projectile,
    observedFrames: observations.length,
    frameSamples: observations.slice(0, 8),
    comparison: 'Three.js Group.position.y after production ProjectileGraphics.update versus the helper and prior local sine arc',
    nativeScope: 'captured FF6098 arithmetic; 20Hz age-to-tick conversion, creation tick origin, and EarlyTicks=1 are source-mapped; live Android frame interpolation is not asserted',
  }));
});
