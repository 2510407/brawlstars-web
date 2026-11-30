import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Vector3 } from 'three';
import type { GameData } from '../../../src/game/core/types';
import { presentationCamera, presentationTransform, hasPresentationCompanion, profileStartPhase, type PresentationManifest } from '../../../src/render/actors/presentation';

const DATA: GameData = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8'));
const PETS: PresentationManifest = JSON.parse(readFileSync(new URL('../../../public/assets/presentation-actors.json', import.meta.url), 'utf8'));
const brawler = (id: string) => DATA.roster.find(b => b.id === id)!;

test('native context fields preserve distinct framing and paired offsets', () => {
  const meg = brawler('meg');
  assert.equal(presentationTransform(meg, 'home').scale, 2.7);
  assert.equal(presentationTransform(meg, 'hero').scale, 2.5);
  assert.equal(presentationTransform(meg, 'profile').scale, 2.8000000000000003);
  assert.deepEqual(presentationTransform(meg, 'hero'), { scale: 2.5, x: 7, y: 0, z: 10 });
  assert.deepEqual(presentationTransform(meg, 'profile'), { scale: 2.8000000000000003, x: -1.2, y: 0, z: 0 });
  assert.equal(hasPresentationCompanion(meg, 'hero'), true);
  assert.equal(hasPresentationCompanion(meg, 'profile'), false);
  assert.equal(hasPresentationCompanion(meg, 'result'), false);
  for (const id of ['jessie', 'nita', 'twins', 'kaze']) {
    for (const context of ['home', 'hero', 'profile', 'result'] as const) assert.equal(hasPresentationCompanion(brawler(id), context), true);
  }
  assert.equal(Object.keys(PETS.actors).length, 10);
  assert.equal(PETS.actors[PETS.owners['mr.p']].character.Name, 'SpawnerDudeTurret');
  const nita = brawler('nita'), bear = PETS.actors[PETS.owners.nita];
  assert.deepEqual(presentationTransform(nita, 'hero'), { scale: 2.5, x: -6, y: 0, z: 10 });
  assert.deepEqual(presentationTransform(bear, 'hero', nita), { scale: 2.97, x: 5, y: 0, z: -12.5 });
});

test('malformed or missing source values fail rather than yielding plausible framing', () => {
  const source = structuredClone(brawler('shelly'));
  delete source.character.HomeScreenScale;
  assert.throws(() => presentationTransform(source, 'home'), /column is missing/);
  source.character.HomeScreenScale = '2.6';
  assert.throws(() => presentationTransform(source, 'home'), /Invalid native/);
  source.character.HomeScreenScale = '';
  assert.equal(presentationTransform(source, 'home').scale, 1);
  source.character.HomeScreenScale = '-100';
  assert.equal(presentationTransform(source, 'home').scale, 1);
});

test('favorite animation phase retains all 100 native time steps and rejects invalid samples', () => {
  const phases = Array.from({ length: 100 }, (_, i) => profileStartPhase((i + 0.5) / 100));
  assert.equal(new Set(phases).size, 100);
  assert.equal(phases[0], 0); assert.equal(phases.at(-1), 1.98);
  assert.equal(profileStartPhase(0.999999), 1.98);
  for (const value of [-1, 1, NaN, Infinity]) assert.throws(() => profileStartPhase(value), /random sample/);
});

test('perspective origin remains at the authored foot anchor across canvas shapes', () => {
  for (const [width, height] of [[1440, 900], [844, 390], [390, 844]]) {
    const slot = { x: width * 0.56, y: height * 0.81, width: 263, height: 336, context: 'home' as const };
    const camera = presentationCamera(slot, width, height);
    const origin = new Vector3().project(camera);
    assert.ok(Math.abs((origin.x + 1) * width / 2 - slot.x) < 1e-9);
    assert.ok(Math.abs((1 - origin.y) * height / 2 - slot.y) < 1e-9);
    assert.equal(camera.fov, 20);
    assert.equal(camera.near, 10.5);
    assert.equal(camera.far, 1050);
  }
  assert.throws(() => presentationCamera({ x: 0, y: 0, width: 0, height: 100, context: 'home' }, 100, 100), /invalid/);
});
