import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ACTOR_ROTATION, ActorRotation } from '../../../src/render/actors/actor-rotation';

test('horizontal drag uses the native dead zone, direction and per-frame clamp', () => {
  const rotation = new ActorRotation();
  rotation.begin(100); rotation.move(107); rotation.update(1 / 60);
  assert.equal(rotation.angle, 0);
  rotation.move(108); rotation.update(1 / 60);
  assert.equal(rotation.angle, 14);
  rotation.move(208); rotation.update(1 / 60);
  assert.equal(rotation.angle, 69);
  rotation.move(-100); rotation.update(1 / 60);
  assert.equal(rotation.angle, 14);
  rotation.cancel(); rotation.update(1 / 60);
  assert.equal(rotation.velocity, 0);
});

test('release averages four native motion samples and cancellation discards inertia', () => {
  const rotation = new ActorRotation();
  rotation.begin(0);
  for (const x of [8, 18, 28, 38]) { rotation.move(x); rotation.update(1 / 60); }
  const angle = rotation.angle;
  rotation.release(); rotation.update(1 / 60);
  assert.equal(rotation.angle, angle);
  assert.equal(rotation.velocity, 18.5);
  rotation.update(1 / 60);
  assert.equal(rotation.angle, angle + 18.5);
  rotation.cancel(); const stopped = rotation.angle;
  rotation.update(1 / 60);
  assert.equal(rotation.angle, stopped);
});

test('inertia and return match snapshots from the original ARM64 DD7DCC instructions', () => {
  const cases = JSON.parse(readFileSync(new URL('./actor-rotation-vectors.json', import.meta.url), 'utf8')).cases;
  for (const row of cases) {
    const rotation = new ActorRotation();
    const speed = Math.abs(row.speed);
    Object.assign(rotation, { angle: 100, velocity: row.speed,
      decay: speed > 54 ? Math.fround(0.12) : speed > 27.5 ? Math.fround(0.4) : speed > Math.fround(55 * Math.fround(1 / 6)) ? 1.5 : 10 });
    for (let frame = 1; frame <= 420; frame++) {
      rotation.update(ACTOR_ROTATION.tick);
      const expected = row.values.find((v: { frame: number }) => v.frame === frame);
      if (!expected) continue;
      assert.ok(Math.abs(rotation.angle - expected.angle) < 0.0001, `${row.speed}, frame ${frame}: ${rotation.angle} != ${expected.angle}`);
      assert.ok(Math.abs(rotation.velocity - expected.velocity) < 0.00002, `${row.speed}, frame ${frame}: velocity`);
    }
  }
});

test('browser refresh rate does not change the native release trajectory', () => {
  const run = (fps: number) => {
    const rotation = new ActorRotation();
    rotation.begin(0); rotation.move(40); rotation.update(1 / 60); rotation.release();
    for (let i = 0; i < fps * 5; i++) rotation.update(1 / fps);
    return rotation.angle;
  };
  assert.equal(run(30), run(60));
  assert.equal(run(144), run(60));
});
