import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MapArchive, MapMakerSession, mapMakerGame } from '../../../src/platform/mapmaker/mapmaker';
import { MapMakerValidationError, TELEPORT_LIMIT_TID, TELEPORT_SAVE_TID, specialPlacementAtLimit, teleportCounts, teleportSaveIssue } from '../../../src/platform/mapmaker/mapmaker-teleports';
import type { GameData } from '../../../src/game/core/types';

test('local identity counts agree with the original CA3A94 replay fixtures', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/special-tile-gameplay/teleport-rule-grok/count-oracle/native-results.json', import.meta.url), 'utf8'));
  assert.equal(oracle.status, 'passed'); assert.equal(oracle.everyInstructionCheckedAgainstExecutablePT_LOAD, true);
  const names: Record<string, string> = { Teleport1: 'c', Teleport2: 'd', Teleport3: 'e', Teleport4: 'f' };
  let checked = 0;
  for (const row of oracle.cases) for (const run of row.runs) {
    const rows = row.grid.slice(0, run.height).map((line: string) => line.split(' ').slice(0, run.width).map(name => names[name] ?? '.').join(''));
    assert.deepEqual(Object.values(teleportCounts(rows)), run.counts);
    assert.ok(run.returnedToSentinel && run.bodyBytesUnchanged && run.instructionCount > 0); checked++;
  }
  assert.equal(checked, 7);
});

test('Teleport counts use distinct source identities and exclude Open companions', () => {
  assert.deepEqual(teleportCounts(['c.c.d.', '....ef']), { c: 2, d: 1, e: 1, f: 1 });
  assert.equal(teleportSaveIssue(['......']), null);
  for (const code of 'cdef') {
    assert.equal(teleportSaveIssue([code]), TELEPORT_SAVE_TID);
    assert.equal(teleportSaveIssue([code + code]), null);
    assert.equal(teleportSaveIssue([code + code + code]), null, 'SAVE tests count==1; placement enforces the maximum separately');
  }
  assert.equal(teleportSaveIssue(['ccd']), TELEPORT_SAVE_TID, 'another type does not complete the missing object');
});

function fixture() {
  const source = JSON.parse(readFileSync(new URL('../../../public/assets/native/mapmaker/data.json', import.meta.url), 'utf8'));
  const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
  const game = mapMakerGame(base, source.catalogue, source.environment);
  game.specialTileModels = { Teleport1: 'special_teleport1', Teleport2: 'special_teleport2', Teleport3: 'special_teleport3', Teleport4: 'special_teleport4' };
  let raw: string | null = null, writes = 0;
  const storage = { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; writes++; } };
  const session = new MapMakerSession(game, source.catalogue, new MapArchive(game, source.catalogue, storage));
  session.create('Teleports');
  return { session, storage, writes: () => writes };
}

test('SAVE refuses a single object without persisting, then recovers after a second placement', async () => {
  for (const code of 'cdef') {
    const { session, storage, writes } = fixture(); session.tile = code;
    session.paint(2, 4); const first = session.draft!.rows;
    await assert.rejects(session.save(), error => error instanceof MapMakerValidationError && error.tid === TELEPORT_SAVE_TID);
    assert.equal(writes(), 0); assert.equal(session.record, null); assert.deepEqual(session.draft!.rows, first);
    session.paint(6, 4); await session.save(); assert.equal(writes(), 1);
    const saved = storage.getItem(); const pair = session.draft!.rows;
    assert.equal(session.paint(10, 4), false); assert.equal(session.lastPaintNotice, TELEPORT_LIMIT_TID);
    assert.deepEqual(session.draft!.rows, pair, 'third object is refused before replacing cells');
    assert.equal(session.paint(2, 4), false, 'native maximum check also precedes reapplication at an existing object');
    session.tile = '.'; session.paint(6, 4);
    await assert.rejects(session.save(), MapMakerValidationError); assert.equal(storage.getItem(), saved); assert.equal(writes(), 1);
    session.paint(2, 4); await session.save(); assert.equal(writes(), 2, 'removing both is valid');
  }
});

test('mirror placement retains the first two accepted branches and refuses the rest in one undo group', () => {
  const { session } = fixture(); session.tile = 'c'; session.placementMode = 4;
  const before = session.draft!.rows;
  session.beginStroke(); assert.equal(session.paint(2, 4), true); session.endStroke();
  assert.equal(teleportCounts(session.draft!.rows).c, 2);
  assert.equal(session.lastPaintNotice, TELEPORT_LIMIT_TID);
  session.undo(); assert.deepEqual(session.draft!.rows, before); assert.equal(session.canUndo, false);
});

test('Healing uses its separate native maximum of twenty; SpringBoard has no armed object cap', () => {
  assert.equal(specialPlacementAtLimit(['y'.repeat(19)], 'y'), false);
  assert.equal(specialPlacementAtLimit(['y'.repeat(20)], 'y'), true);
  assert.equal(specialPlacementAtLimit(['K'.repeat(100)], 'K'), false);
  const { session } = fixture(); session.game.specialTileModels!.Healing = 'special_healing'; session.tile = 'y';
  let placed = 0;
  for (const y of [4, 7, 10, 13]) for (const x of [2, 5, 8, 11, 14, 17]) {
    if (placed === 20) break;
    assert.equal(session.paint(x, y), true); placed++;
  }
  assert.equal(placed, 20);
  const rows = session.draft!.rows;
  assert.equal(session.paint(2, 16), false); assert.equal(session.lastPaintNotice, TELEPORT_LIMIT_TID);
  assert.deepEqual(session.draft!.rows, rows);
  assert.equal(teleportSaveIssue(rows), null, 'Healing does not enter the second-Teleport SAVE branch');
});
