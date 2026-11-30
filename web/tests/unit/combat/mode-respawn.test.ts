import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Match } from '../../../src/game/core/match';
import { MODE_RESPAWN_SOURCE, modeRespawnSeconds } from '../../../src/game/modes/mode-respawn';
import type { GameData, Mode } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const DT = 1 / 60;

function scenario(mode: Mode) {
  const arena = DATA.maps.find(map => map.GameModeVariation === mode)!;
  const match = new Match(DATA, arena, 'shelly', 'Normal', 8192);
  for (const fighter of match.fighters) Object.assign(fighter, { cooldown: Infinity, nextThink: Infinity, shield: 0, path: [] });
  return match;
}

function kill(match: Match, victim = match.fighters[3]) {
  victim.shield = 0;
  match.damage(victim, victim.hp + 1, match.player.id);
  assert.equal(victim.hp, 0);
  assert.equal(victim.deaths, 1);
  return victim;
}

function advance(match: Match, seconds: number) {
  for (let i = 0; i < Math.ceil(seconds / DT); i++) match.step(DT);
}

test('native mode respawn table is qualified by target APK and preserves native identities and raw seconds', () => {
  const csv = readFileSync(new URL('../../../../research/native/mapmaker-inputs/apk/csv_logic/game_mode_variations.csv', import.meta.url));
  const digest = createHash('sha256').update(csv).digest('hex');
  assert.equal(digest, '261d66ad9170b6779b92e0cf86d2600fc34c89f890df1aa9bf4d6ec15ee09dd6');
  assert.equal(MODE_RESPAWN_SOURCE.csvSha256, digest);
  const [header, , ...lines] = csv.toString('utf8').trim().split(/\r?\n/);
  const cells = (line: string) => line.split(',').map(cell => {
    assert.ok(cell.startsWith('"') && cell.endsWith('"'));
    return cell.slice(1, -1).replace(/""/g, '"');
  });
  const names = cells(header);
  for (const [mode, source] of Object.entries(MODE_RESPAWN_SOURCE.modes)) {
    const line = lines.find(line => line.startsWith(`"${mode}",`));
    assert.ok(line, `Target mode row missing: ${mode}`);
    const values = cells(line); assert.equal(values.length, names.length);
    const row = Object.fromEntries(names.map((name, index) => [name, values[index]]));
    assert.deepEqual(source, { name: row.Name, shortName: row.ShortName, variation: Number(row.Variation), respawnSeconds: Number(row.RespawnSeconds) });
  }
  assert.deepEqual(Object.fromEntries((['GemGrab', 'Bounty', 'BrawlBall', 'Showdown'] as Mode[]).map(mode => [mode, modeRespawnSeconds(DATA.build, mode)])), {
    GemGrab: 5, Bounty: 3, BrawlBall: 7, Showdown: -1
  });
  assert.throws(() => modeRespawnSeconds({ ...DATA.build, sha: 'different-build' }, 'GemGrab'), /different APK build/);
  assert.throws(() => modeRespawnSeconds({ ...DATA.build, version: '70.648' }, 'Bounty'), /different APK build/);
  assert.throws(() => modeRespawnSeconds(DATA.build, 'unsupported' as Mode), /unresolved/);
});

test('Gem Grab death uses the source five-second delay instead of the old three-second fallback', () => {
  const match = scenario('GemGrab'), victim = kill(match);
  assert.equal(victim.respawn, 5);
  advance(match, 3.05);
  assert.equal(victim.hp, 0, 'fighter must still be eliminated after the former global delay');
  advance(match, 2.05);
  assert.ok(victim.hp > 0, 'fighter returns after the source five-second delay');
});

test('Bounty and Brawl Ball retain their source delays, while Showdown stays eliminated', () => {
  const bounty = scenario('Bounty'), bountyVictim = kill(bounty);
  assert.equal(bountyVictim.respawn, 3);
  advance(bounty, 2.05); assert.equal(bountyVictim.hp, 0);
  advance(bounty, 1.05); assert.ok(bountyVictim.hp > 0);

  const ball = scenario('BrawlBall'), ballVictim = kill(ball);
  assert.equal(ballVictim.respawn, 7);
  advance(ball, 6.05); assert.equal(ballVictim.hp, 0);
  advance(ball, 1.05); assert.ok(ballVictim.hp > 0);

  const showdown = scenario('Showdown'), showdownVictim = kill(showdown);
  assert.equal(showdownVictim.respawn, -1);
  advance(showdown, 10);
  assert.equal(showdownVictim.hp, 0);
  assert.equal(showdownVictim.deaths, 1);
});
