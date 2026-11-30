import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CombatTimeline } from '../../../src/render/combat/combat-clip';
import { fighterFloorScale, fighterFloorTime, floorBranches, validateFighterFloor, FIGHTER_FLOOR_BUILD } from '../../../src/render/combat/fighter-floor';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, new URL("../../", import.meta.url)), 'utf8'));
const native = read('../../research/native/fighter-floor/native-fixtures.json');
const manifest = read('../public/assets/fighter-floor/manifest.json');
const graph = read('../public' + manifest.graphs['sc/ui.sc'].path);
const game = read('../public/assets/game-data.json');

test('floor sizing agrees with original ARM64 radius clamp and initializer, with source percent overrides', () => {
  assert.deepEqual(native.build, manifest.build); assert.equal(native.nativeCodePatched, false);
  assert.equal(native.displayToNative / FIGHTER_FLOOR_BUILD.nativeTile, 1 / FIGHTER_FLOOR_BUILD.displayTile);
  for (const row of native.radiusCases) {
    assert.equal(fighterFloorScale({ CollisionRadius: String(row.radius), FloorIndicatorScale: '' }), row.wrapperScale);
    for (const percent of [50, 100, 125]) assert.equal(fighterFloorScale({ CollisionRadius: String(row.radius), FloorIndicatorScale: String(percent) }), Math.fround(row.wrapperScale * Math.fround(Math.fround(.01) * percent)));
  }
  validateFighterFloor(manifest, game);
  for (const brawler of game.roster) assert.ok(fighterFloorScale(brawler.character) > 0);
  for (const row of [{ CollisionRadius: '', FloorIndicatorScale: '' }, { CollisionRadius: '120', FloorIndicatorScale: 'NaN' }, { CollisionRadius: '120.5', FloorIndicatorScale: '' }]) assert.throws(() => fighterFloorScale(row));
  assert.throws(() => validateFighterFloor(manifest, { ...game, build: { ...game.build, version: 'other' } }));
});

test('all three original floor badges retain source palette and placements while excluding inactive special states', () => {
  const source = JSON.stringify(graph), branches = floorBranches(graph, manifest);
  assert.equal(JSON.stringify(graph), source, 'Source graph stays unchanged');
  for (const name of Object.values(manifest.badges.Medium.roles) as string[]) {
    const clip = graph.clips[graph.exports[name]];
    for (const [phase, childName] of [['base', 'player_circle'], ['ready', 'ulti_ready'], ['aim', 'ulti_ring']]) {
      const id = branches.exports[`${name}#floor:${phase}`], branch = branches.clips[id], index = clip.names.indexOf(childName);
      assert.deepEqual(branch.frames[0], clip.frames[0].filter((element: number[]) => element[0] === index));
      const parts = new CombatTimeline(branches, id).sample(1 / 60, 0);
      assert.ok(parts.length > 0 && parts.every(part => part.path.startsWith(`root/${index}/`)));
      if (phase === 'base') assert.deepEqual(parts[0].color, graph.colors[clip.frames[0].find((element: number[]) => element[0] === index)[2]]);
    }
  }
});

test('Super floor clips start after reset frame and hold the final source pose instead of looping', () => {
  const branches = floorBranches(graph, manifest);
  for (const name of Object.values(manifest.badges.Medium.roles) as string[]) for (const phase of ['ready', 'aim']) {
    const id = branches.exports[`${name}#floor:${phase}`], clip = branches.clips[id], child = branches.clips[clip.children[clip.frames[0][0][0]]];
    assert.equal(child.frames.length, 76); assert.equal(child.fps, 60);
    assert.equal(fighterFloorTime(0, child.frames.length, child.fps), 1 / 60);
    const timeline = new CombatTimeline(branches, id);
    const initial = timeline.sample(fighterFloorTime(0, 76, 60), 0), final = timeline.sample(fighterFloorTime(2, 76, 60), 0);
    assert.notDeepEqual(initial, final); assert.deepEqual(timeline.sample(fighterFloorTime(40, 76, 60), 0), final);
  }
  assert.throws(() => fighterFloorTime(-1, 76, 60)); assert.throws(() => fighterFloorTime(0, 1, 60));
});
