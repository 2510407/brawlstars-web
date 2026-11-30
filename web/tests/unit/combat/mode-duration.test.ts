import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import { modeDurationSeconds, MODE_DURATION_SOURCE } from '../../../src/game/modes/mode-duration';
import type { GameData, Mode } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const PROOF = new URL('../../../../research/native/combat-mode-limits-current/root-source-capture.json', import.meta.url);
const csvPath = new URL('../../../../research/native/mapmaker-inputs/apk/csv_logic/game_mode_variations.csv', import.meta.url);

test('positive mode durations agree with target CSV rows and original ARM64 execution', () => {
  const csv = readFileSync(csvPath);
  assert.equal(createHash('sha256').update(csv).digest('hex'), MODE_DURATION_SOURCE.csvSha256);
  const [header, , ...lines] = csv.toString('utf8').trim().split(/\r?\n/);
  const cells = (line: string) => line.split(',').map(cell => {
    assert.ok(cell.startsWith('"') && cell.endsWith('"'));
    return cell.slice(1, -1).replace(/""/g, '"');
  });
  const keys = cells(header);
  for (const [mode, seconds] of Object.entries(MODE_DURATION_SOURCE.seconds)) {
    const line = lines.find(line => line.startsWith(`"${mode}",`));
    assert.ok(line);
    const values = cells(line); assert.equal(values.length, keys.length);
    assert.equal(Number(values[keys.indexOf('BattleTicks')]), seconds);
  }
  const fixtures = JSON.parse(readFileSync(new URL('../../../../research/native/combat-mode-limits-current/native-duration-fixtures.json', import.meta.url), 'utf8'));
  assert.equal(fixtures.status, 'passed'); assert.equal(fixtures.samples.length, 12);
  assert.equal(fixtures.sourceProofSha256, createHash('sha256').update(readFileSync(PROOF)).digest('hex'));
  for (const sample of fixtures.samples)
    assert.equal(modeDurationSeconds(DATA.build, sample.mode), sample.relativeDurationSeconds);
  assert.throws(() => modeDurationSeconds({ ...DATA.build, sha: 'other' }, 'Showdown'), /different APK build/);
  assert.throws(() => modeDurationSeconds(DATA.build, 'unknown' as Mode), /unresolved/);
});

test('Showdown remains active past the old 210-second limit and uses the source 800-second horizon', () => {
  const arena = DATA.maps.find(m => m.GameModeVariation === 'Showdown')!;
  const match = new Match(DATA, arena, 'shelly', 'Normal', 8192);
  for (const f of match.fighters) Object.assign(f, { cooldown: Infinity, nextThink: Infinity, shield: 1e9, path: [] });
  assert.equal(match.timeLimit, 800);
  match.time = 210 - 1 / 60;
  match.step(1 / 30);
  assert.ok(match.time > 210);
  assert.equal(match.alive.length, 10);
  assert.equal(match.result, null, 'surviving fighters must not be ended at the former shared 210-second horizon');
  match.time = 800 - 1 / 60;
  match.step(1 / 30);
  assert.ok(match.result, 'the local continuous-time bridge still applies the source nominal horizon');
});

test('Gem Grab and Bounty retain their source horizons', () => {
  for (const mode of ['GemGrab', 'Bounty'] as const) {
    const match = new Match(DATA, DATA.maps.find(m => m.GameModeVariation === mode)!, 'shelly', 'Normal', 8192);
    assert.equal(match.timeLimit, mode === 'GemGrab' ? 210 : 120);
  }
});
