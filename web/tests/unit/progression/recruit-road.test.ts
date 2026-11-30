import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NativeUI } from '../../../src/ui/core/native';
import { fameIconPlacement, fameTier, localRecruitRoadSnapshot, validateRecruitRoad, type RecruitRoadData } from '../../../src/ui/progression/recruit-road-data';
import type { GameData } from '../../../src/game/core/types';
const read = (name: string) => JSON.parse(readFileSync(new URL(name, new URL("../../", import.meta.url)), 'utf8'));
const data = read('../public/assets/native/recruit_road/data.json') as RecruitRoadData;
const native = new NativeUI(read('../public/assets/native/recruit_road/ui.json'));

test('Fame selection matches all76 original ARM64 threshold cases and all24 CSV costs', () => {
  const audit = read('../../research/native/recruit-road/fame-tier-audit.json'); assert.equal(audit.status, 'passed'); assert.equal(audit.cases.length, 76);
  for (const c of audit.cases) { const result = fameTier(c.points, data); assert.equal(result.index, c.tierIndex); assert.equal(result.row.Name, c.name); }
  for (const c of audit.records) assert.equal(Number(data.tiers[c.index].FameToNext), c.cost);
  for (const invalid of [NaN, Infinity, 0.5, 0x80000000]) assert.throws(() => fameTier(invalid, data), /Invalid Fame/);
});

test('Recruitment scenes reject foreign builds,incomplete tiers and missing referenced icons', () => {
  assert.doesNotThrow(() => validateRecruitRoad({ native, data }));
  const wrong = structuredClone(data); wrong.build.sha = 'foreign'; assert.throws(() => validateRecruitRoad({ native, data: wrong }), /different build/);
  const short = structuredClone(data); short.tiers.pop(); assert.throws(() => validateRecruitRoad({ native, data: short }), /incomplete/);
  const orphan = structuredClone(data); orphan.tiers[0].IconStarsExportName = 'missing'; assert.throws(() => validateRecruitRoad({ native, data: orphan }), /artwork/);
});

test('All24 Fame planet/star replacements match original mode3 float32 setters and floor placement', () => {
  const audit = read('../../research/native/recruit-road/fame-icon-audit.json'); assert.equal(audit.status, 'passed'); assert.equal(audit.cases.length, 24);
  for (const c of audit.cases) assert.deepEqual(fameIconPlacement(native, c.icon), c.result);
  assert.throws(() => fameIconPlacement(native, 'missing'), /dimensions/);
});

test('All-playable local recruitment is an explicit read-only policy and never converts Credits to Fame', () => {
  const game = read('../public/assets/game-data.json') as GameData, before = JSON.stringify(game);
  const snapshot = localRecruitRoadSnapshot(game);
  assert.equal(snapshot.provenance, 'local-all-playable'); assert.equal(snapshot.owned.length, 111); assert.deepEqual(snapshot.queue, []); assert.equal(snapshot.fame, 0);
  assert.equal(JSON.stringify(game), before);
  assert.throws(() => localRecruitRoadSnapshot({ ...game, roster: [game.roster[0], game.roster[0]] }), /invalid/);
  assert.throws(() => localRecruitRoadSnapshot({ ...game, build: { ...game.build, sha: 'foreign' } }), /invalid/);
});
