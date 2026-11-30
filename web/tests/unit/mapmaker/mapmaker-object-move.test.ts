import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { GameData } from '../../../src/game/core/types';
import { createMapDraft, setMapDraftTile } from '../../../src/platform/mapmaker/map-draft';
import { MapMakerObjectMove } from '../../../src/platform/mapmaker/mapmaker-object-move';
import { MapArchive, MapMakerSession, type MapMakerCatalogue } from '../../../src/platform/mapmaker/mapmaker';
import { executeMode2Drop, type Mode2DropInput } from '../../../src/platform/mapmaker/mapmaker-move-drop';

const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const game: GameData = { ...base, maps: [{ Name: 'MoveFixture', Map: 'MoveFixture', displayName: 'Synthetic move fixture', LocationTheme: 'Default', GameModeVariation: 'GemGrab', rows: ['......', '......', '......', '......', '......', '.....1'] }] };
const empty = () => createMapDraft(game, 'MoveFixture');

test('runtime callback dispatcher matches the recorded calls and slot stores in all 18 native runs', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-native-placement/input-controller/move-drop-oracle/native-results.json', import.meta.url), 'utf8'));
  assert.equal(oracle.status, 'passed'); assert.equal(oracle.cases.length, 18);
  let totalCalls = 0, totalHides = 0;
  for (const row of oracle.cases) {
    assert.equal(row.returned, true); assert.equal(row.everyInstructionMatchesPtLoad, true);
    const slots = [];
    for (const slot of row.slots) slots.push({ originX: slot.origin[0], originY: slot.origin[1], id: slot.pointer === '0x0' ? null : slot.pointer, cell96: slot.cell96 });
    const actual = executeMode2Drop(slots as unknown as Mode2DropInput['slots'], direction => {
      const slot = row.slots[direction]; return { accepted: slot.accept === true, x: slot.target[0], y: slot.target[1] };
    }, call => row.slots[call.direction][call.a6 ? 'commit' : 'restore'] === true);
    let direction = -1;
    const calls = [], hides = [];
    for (const event of row.events) {
      if (event.stub === 'C9F02C') direction = event.direction;
      if (event.stub === 'loc_8A4B4C') hides.push(event.direction);
      if (event.stub === 'CA03B4') calls.push({ direction, id: event.pointer, x: event.x, y: event.y, cell96: event.cell96, a6: event.a6, a7: event.a7, accepted: event.returnedBit0 === 1 });
    }
    assert.deepEqual(actual.calls, calls, row.name);
    assert.deepEqual(actual.directions.filter(item => item.previewHidden).map(item => item.direction), hides, row.name);
    for (const after of row.slotsAfter) {
      assert.deepEqual(actual.directions[after.direction as 0 | 1 | 2 | 3].slot, { originX: after.origin[0], originY: after.origin[1], id: after.pointer === '0x0' ? null : after.pointer, cell96: after.cell96 }, row.name);
    }
    totalCalls += calls.length; totalHides += hides.length;
  }
  assert.equal(totalCalls, 25); assert.equal(totalHides, 20);
});

test('a move preserves SpringBoard raw orientation through successful drop and origin fallback', () => {
  const original = setMapDraftTile(game, empty(), 1, 1, 'P');
  const move = new MapMakerObjectMove(game, original, 2, 2, 0);
  assert.equal(move.pickup.lifted.rows[1][1], '.');
  assert.equal(move.preview(3, 1)[0]?.code, 'P');
  const drop = move.drop(3, 1);
  assert.equal(drop.draft.rows[1][3], 'P'); assert.equal(drop.draft.rows[1][1], '.');
  assert.deepEqual(drop.result.calls.map(call => [call.x, call.y, call.cell96, call.a6, call.a7]), [[3, 1, 3, 1, 0]]);
  for (const target of [[6, 6], [4, 4]]) {
    const fallback = move.drop(target[0], target[1]);
    assert.deepEqual(fallback.draft.rows, original.rows);
    assert.equal(fallback.result.directions[0].disposition, 'restored');
    assert.deepEqual(fallback.result.calls.map(call => [call.a6, call.accepted]), [[1, false], [0, true]]);
  }
  const blocked = setMapDraftTile(game, original, 3, 1, 'J');
  const rejected = new MapMakerObjectMove(game, blocked, 2, 2, 0).drop(3, 1);
  assert.deepEqual(rejected.draft.rows, blocked.rows, 'type 74 at the drop anchor rejects placement and restores the origin');
});

test('pickup refresh permits moving one of two Teleports without manufacturing a stale quota refusal', () => {
  let original = setMapDraftTile(game, empty(), 0, 0, 'c');
  original = setMapDraftTile(game, original, 3, 0, 'c');
  const move = new MapMakerObjectMove(game, original, 1, 1, 0);
  const dropped = move.drop(1, 3);
  assert.equal(dropped.notice, null); assert.equal(dropped.result.directions[0].disposition, 'committed');
  assert.equal(dropped.draft.rows[3][1], 'c'); assert.equal(dropped.draft.rows[0][3], 'c');
  assert.equal(dropped.draft.rows.join('').split('c').length - 1, 2);
});

test('mirrored moves carry four independent stored orientations without C9F89C rotation', () => {
  const wide = { ...game, maps: [{ ...game.maps[0], rows: Array(9).fill('.........') as string[] }] };
  let draft = createMapDraft(wide, 'MoveFixture');
  for (const [x, y, code] of [[0, 0, 'U'], [6, 0, 'H'], [0, 6, 'P'], [6, 6, 'Z']] as const) draft = setMapDraftTile(wide, draft, x, y, code);
  const move = new MapMakerObjectMove(wide, draft, 1, 1, 4);
  const dropped = move.drop(1, 3);
  assert.deepEqual(dropped.result.calls.map(call => [call.x, call.y, call.id, call.cell96]), [[1, 2, 'U', 1], [6, 2, 'H', 2], [1, 5, 'P', 3], [6, 5, 'Z', 7]]);
  for (const [x, y, code] of [[1, 2, 'U'], [6, 2, 'H'], [1, 5, 'P'], [6, 5, 'Z']] as const) assert.equal(dropped.draft.rows[y][x], code);
});

test('over-limit input preserves two native refusals instead of inventing a successful restoration', () => {
  const wide = { ...game, maps: [{ ...game.maps[0], rows: Array(8).fill('........') as string[] }] };
  let draft = createMapDraft(wide, 'MoveFixture');
  for (const x of [0, 3, 6]) draft = setMapDraftTile(wide, draft, x, 0, 'c');
  const move = new MapMakerObjectMove(wide, draft, 0, 0, 0);
  const dropped = move.drop(0, 4);
  assert.equal(dropped.notice, 'TID_MAP_EDITOR_CANNOT_SAVE_MAX_OBJECTS');
  assert.equal(dropped.result.directions[0].disposition, 'unrestored');
  assert.equal(dropped.result.directions[0].placedCell, null);
  assert.deepEqual(dropped.result.calls.map(call => call.accepted), [false, false]);
  assert.deepEqual(dropped.draft.rows, move.pickup.lifted.rows);
});

test('sequential service callbacks preserve refusals, fallback order and independent later slots', () => {
  const slots = [0, 1, 2, 3].map(index => ({ originX: index, originY: 1, id: index === 3 ? null : 'P', cell96: 3 })) as unknown as Mode2DropInput['slots'];
  const calls: unknown[] = [];
  const result = executeMode2Drop(slots, direction => ({ accepted: direction !== 1, x: 10 + direction, y: 2 }), call => {
    calls.push([call.direction, call.x, call.a6, call.cell96]);
    return call.direction === 2;
  });
  assert.deepEqual(calls, [[0, 10, 1, 3], [0, 0, 0, 3], [2, 12, 1, 3]]);
  assert.deepEqual(result.directions.map(row => row.disposition), ['unrestored', 'kept', 'committed', 'skipped']);
  assert.equal(result.directions[0].placedCell, null);
  assert.deepEqual(result.directions[1].slot, slots[1]);
});

test('session cancellation is atomic and a complete move is one undo/redo operation without storage writes', async () => {
  const catalogue = JSON.parse(readFileSync(new URL('../../../../research/native/mapmaker-local/source-catalogue.json', import.meta.url), 'utf8')) as MapMakerCatalogue;
  const localCatalogue = { ...catalogue, environments: [{ ...catalogue.environments[0], template: 'MoveFixture' }] };
  let writes = 0;
  const archive = new MapArchive(game, localCatalogue, { getItem: () => null, setItem: () => { writes++; } });
  const session = new MapMakerSession(game, localCatalogue, archive);
  session.create('Move fixture');
  session.draft = setMapDraftTile(game, session.draft!, 1, 1, 'P');
  const original = session.draft;
  assert.equal(session.beginObjectMove(2, 2), true);
  assert.deepEqual(session.initialObjectMovePreview()[0], { x: 1, y: 1, code: 'P', size: 2, cell96: 3 }, 'initial ghost stays at the adopted origin when picking a companion');
  await assert.rejects(session.save(), /Finish moving/);
  assert.equal(session.canUndo, false);
  assert.equal(session.cancelObjectMove(), true); assert.equal(session.draft, original);
  assert.equal(session.canUndo, false);
  session.beginObjectMove(2, 2); session.dropObjectMove(3, 1);
  const dropped = session.draft;
  assert.equal(dropped!.rows[1][3], 'P'); assert.equal(session.movingObject, false);
  session.undo(); assert.deepEqual(session.draft!.rows, original.rows);
  session.redo(); assert.deepEqual(session.draft!.rows, dropped!.rows);
  session.beginObjectMove(3, 1); session.beginCreate();
  assert.equal(session.movingObject, false); assert.equal(session.draft, null);
  assert.equal(writes, 0);
});
