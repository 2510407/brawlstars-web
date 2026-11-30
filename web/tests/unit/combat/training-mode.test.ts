import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createTrainingGroundMatch } from '../../../src/game/core/match';
import { TRAINING_MODE_SOURCE, TrainingDamageMeter, validateTrainingGroundLayout } from '../../../src/game/modes/training-mode';
import type { GameData, TrainingArena, TrainingGroundRuntimeLayout } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const ARENA: TrainingArena = {
  Name: 'Training', TID: '', Map: 'Training', displayName: 'Training Grounds', LocationTheme: 'OldTownTutorial',
  GameModeVariation: 'Training', rows: Array.from({ length: 33 }, () => '.'.repeat(17)),
};

const LAYOUT: TrainingGroundRuntimeLayout = {
  buildFingerprint: TRAINING_MODE_SOURCE.buildFingerprint,
  snapshotPath: 'fixture://synthetic-world-layout',
  mapRows: Array.from({ length: 33 }, () => '.'.repeat(17)),
  playerSpawn: { x: 10.5, y: 29.5 },
  targets: [
    { nativeObjectId: 9001, characterInstanceId: 167, team: -1, x: 5.5, y: 10.5 },
    { nativeObjectId: 9002, characterInstanceId: 168, team: -1, x: 8.5, y: 10.5 },
    { nativeObjectId: 9003, characterInstanceId: 169, team: -1, x: 11.5, y: 10.5 },
    { nativeObjectId: 9004, characterInstanceId: 170, team: -1, x: 14.5, y: 10.5 },
  ],
};

test('Training Grounds match uses the selected brawler, source targets, and an unbounded non-result session', () => {
  const match = createTrainingGroundMatch(DATA, ARENA, 'shelly', LAYOUT, 71, 'Training player');
  assert.equal(match.mode, 'Training');
  assert.equal(match.ranked, false);
  assert.equal(match.fighters.length, 1);
  assert.equal(match.player.brawler.id, 'shelly');
  assert.equal(match.player.powerLevel, 11);
  assert.equal(match.player.maxHp, 7800);
  assert.equal(match.player.superCharge, 1);
  assert.equal(match.player.cooldown, 0);
  assert.equal(match.timeLimit, Number.POSITIVE_INFINITY);
  assert.equal(match.trainingTargets.length, 4);
  assert.deepEqual(match.trainingTargets.map(target => [target.characterInstanceId, target.characterId, target.maxHp]), [
    [167, 'TrainingDummySmall', 1500],
    [168, 'TrainingDummyMedium', 4000],
    [169, 'TrainingDummyBig', 100000],
    [170, 'TrainingDummyShooting', 4000],
  ]);

  const medium = match.trainingTargets[1]!;
  match.damage(medium, 1200, match.player.id);
  assert.equal(medium.hp, 2800);
  assert.equal(match.trainingDps, 1200);
  assert.equal(match.player.damageDealt, 1200);
  match.damage(medium, 2800, match.player.id);
  assert.equal(medium.hp, 0);
  assert.equal(match.player.kills, 0);
  assert.equal(match.result, null);
  assert.equal(match.trainingDps, 4000);

  for (let tick = 0; tick < 301; tick++) match.step(1 / 60);
  assert.equal(medium.hp, 4000);
  assert.equal(match.result, null);
  match.time = 10_000;
  match.step(1 / 60);
  assert.equal(match.result, null);
});

test('Training Grounds rejects missing, foreign-build, malformed, and duplicate native world layouts', () => {
  assert.throws(() => validateTrainingGroundLayout(ARENA, { ...LAYOUT, buildFingerprint: 'foreign' }), /pinned APK/);
  assert.throws(() => validateTrainingGroundLayout(ARENA, { ...LAYOUT, mapRows: ['.......', '....'] }), /rectangular/);
  assert.throws(() => validateTrainingGroundLayout(ARENA, { ...LAYOUT, targets: LAYOUT.targets.slice(0, 3) }), /four Training Ground/);
  assert.throws(() => validateTrainingGroundLayout(ARENA, {
    ...LAYOUT, targets: LAYOUT.targets.map((target, index) => ({ ...target, nativeObjectId: index ? target.nativeObjectId : LAYOUT.targets[1]!.nativeObjectId })),
  }), /unique native object IDs/);
  assert.throws(() => validateTrainingGroundLayout({ ...ARENA, GameModeVariation: 'Training', Name: 'NotTraining' }, LAYOUT), /source Training/);
  assert.throws(() => createTrainingGroundMatch(DATA, ARENA, 'not-a-brawler', LAYOUT), /Unknown brawler/);
});

test('Training damage meter drops samples once they leave the explicit local one-second window', () => {
  const meter = new TrainingDamageMeter();
  meter.record(2, 2400);
  meter.record(2.4, 528);
  assert.equal(meter.read(2.4), 2928);
  assert.equal(meter.read(3.01), 528);
  assert.equal(meter.read(3.41), 0);
  meter.record(4, -1);
  assert.equal(meter.read(4), 0);
});
