import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { GameData } from '../../../src/game/core/types';
import { createMapDraft, setMapDraftTile } from '../../../src/platform/mapmaker/map-draft';
import { liftMapDraftObject, liftMapDraftObjects, mapDraftObjectAt } from '../../../src/platform/mapmaker/mapmaker-objects';
import { nativePlacementTransform } from '../../../src/platform/mapmaker/mapmaker-placement';

const base = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const game: GameData = { ...base, maps: [{ Name: 'ObjectFixture', Map: 'ObjectFixture', displayName: 'Synthetic object fixture', LocationTheme: 'Default', GameModeVariation: 'GemGrab', rows: ['......', '......', '......', '......', '......', '.....1'] }] };

test('all companion cells resolve the original encoded object and SpringBoard state', () => {
  const codes = 'KUHPLOGZcdefy';
  for (const code of codes) {
    const draft = setMapDraftTile(game, createMapDraft(game, 'ObjectFixture'), 1, 1, code);
    const origin = mapDraftObjectAt(draft, 1, 1)!;
    assert.equal(origin.code, code); assert.equal(origin.size, 2); assert.ok(Object.isFrozen(origin));
    for (const [x, y] of [[2, 1], [1, 2], [2, 2]]) assert.deepEqual(mapDraftObjectAt(draft, x, y), origin);
    if ('KUHPLOGZ'.includes(code)) assert.equal(origin.cell96, 'KUHPLOGZ'.indexOf(code));
    else assert.equal(origin.cell96, -1);
  }
});

test('lift removes the whole footprint while retaining immutable origin, state and original snapshot', () => {
  const empty = createMapDraft(game, 'ObjectFixture');
  const draft = setMapDraftTile(game, empty, 1, 1, 'P');
  const pickup = liftMapDraftObject(game, draft, 2, 2)!;
  assert.deepEqual(pickup.object, { x: 1, y: 1, code: 'P', size: 2, cell96: 3 });
  assert.equal(pickup.before, draft); assert.equal(draft.rows[1][1], 'P');
  assert.deepEqual(pickup.lifted.rows, empty.rows); assert.ok(Object.isFrozen(pickup));
  assert.equal(mapDraftObjectAt(pickup.lifted, 1, 1), null);
});

test('ordinary objects use their own cell while empty, outside and fixed spawn cells are not picked', () => {
  const empty = createMapDraft(game, 'ObjectFixture');
  assert.equal(mapDraftObjectAt(empty, 2, 2), null); assert.equal(mapDraftObjectAt(empty, -1, 2), null);
  assert.equal(mapDraftObjectAt(empty, 5, 5), null);
  const draft = setMapDraftTile(game, empty, 2, 2, 'M');
  assert.deepEqual(mapDraftObjectAt(draft, 2, 2), { x: 2, y: 2, code: 'M', size: 1, cell96: -1 });
  assert.deepEqual(liftMapDraftObject(game, draft, 2, 2)!.lifted.rows, empty.rows);
  assert.throws(() => mapDraftObjectAt(empty, 0.5, 2), TypeError);
});

test('four-direction pickup reads each changed snapshot and preserves each origin and orientation', () => {
  const clearGame = { ...game, maps: [{ ...game.maps[0], rows: Array(6).fill('......') as string[] }] };
  const empty = createMapDraft(clearGame, 'ObjectFixture');
  let draft = empty;
  for (const [x, y, code] of [[0, 0, 'U'], [4, 0, 'H'], [0, 4, 'P'], [4, 4, 'Z']] as const) draft = setMapDraftTile(clearGame, draft, x, y, code);
  const pickup = liftMapDraftObjects(clearGame, draft, 1, 1, 4);
  assert.equal(pickup.before, draft);
  assert.deepEqual(pickup.slots.map(slot => slot && [slot.x, slot.y, slot.code, slot.cell96]), [
    [0, 0, 'U', 1], [4, 0, 'H', 2], [0, 4, 'P', 3], [4, 4, 'Z', 7],
  ]);
  assert.deepEqual(pickup.lifted.rows, empty.rows);
  assert.ok(Object.isFrozen(pickup.slots));
  assert.equal(draft.rows[0][0], 'U');
});

test('a footprint reached again by another direction is not picked twice', () => {
  const wide = { ...game, maps: [{ ...game.maps[0], rows: ['...', '...', '...'] }] };
  const empty = createMapDraft(wide, 'ObjectFixture');
  const draft = setMapDraftTile(wide, empty, 1, 0, 'y');
  assert.deepEqual(nativePlacementTransform({ mode: 4, branch: 1, width: 3, height: 3, x: 1, y: 0, footprint2: false, specialSelected: false }), { accepted: true, x: 1, y: 0 });
  const pickup = liftMapDraftObjects(wide, draft, 1, 0, 4);
  assert.equal(pickup.slots.filter(Boolean).length, 1);
  assert.equal(pickup.slots[0]?.code, 'y');
  assert.deepEqual(pickup.lifted.rows, empty.rows);
});

test('type 74 stays in place and source admission can restrict mirrors or prefer trace', () => {
  const draft = setMapDraftTile(game, emptyFixture(), 1, 1, 'J');
  assert.equal(liftMapDraftObject(game, draft, 1, 1), null);
  assert.equal(liftMapDraftObjects(game, draft, 1, 1, 0).lifted, draft);
  let pair = setMapDraftTile(game, emptyFixture(), 0, 0, 'M');
  pair = setMapDraftTile(game, pair, 5, 0, 'M');
  const single = liftMapDraftObjects(game, pair, 0, 0, 1, { specialSelected: true });
  assert.equal(single.lifted.rows[0][5], 'M'); assert.equal(single.slots.filter(Boolean).length, 1);
  const remote = setMapDraftTile(game, emptyFixture(), 5, 0, 'M');
  assert.equal(liftMapDraftObjects(game, remote, 0, 0, 1, { traceAllowed: true }).lifted, remote);
  assert.equal(liftMapDraftObjects(game, remote, 0, 0, 1, { traceAllowed: false }).lifted.rows[0][5], '.');
});

function emptyFixture() { return createMapDraft(game, 'ObjectFixture'); }
