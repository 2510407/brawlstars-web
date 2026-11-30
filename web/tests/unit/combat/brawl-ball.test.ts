import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BALL_POLICY, BrawlBall } from '../../../src/game/modes/brawl-ball';
import { Grid } from '../../../src/game/arena/grid';
import { Match } from '../../../src/game/core/match';
import { distance } from '../../../src/game/core/math';
import type { Arena, GameData } from '../../../src/game/core/types';
import { claimReward, modeUnlocked, readProgression, validateLedger } from '../../../src/platform/progression/progression';
import { readHistoryEntry } from '../../../src/platform/profile/history';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const MAPS = DATA.maps.filter(row => row.GameModeVariation === 'BrawlBall');
const DT = 1 / 60;
const OPEN: Arena = { ...MAPS[0], rows: MAPS[0].rows.map((line, y) => y < 4 || y >= 29 ? line.replace(/Y/g, '.') : line.replace(/[A-Za-z]/g, '.')) };
function scenario(arena = OPEN) {
  const match = new Match(DATA, arena, 'shelly', 'Normal', 517);
  for (const f of match.fighters) Object.assign(f, { cooldown: 99999, nextThink: Infinity, path: [], shield: 0 });
  match.player.cooldown = 0;
  return match;
}
function acquire(match: Match, x = 10.5, y = 16.5) {
  Object.assign(match.player, { x, y, cooldown: 0 });
  Object.assign(match.ball!, { x, y, vx: 0, vy: 0, remaining: 0, carrier: null, pickupLock: 0 });
  match.step(DT);
  assert.equal(match.ball!.carrier, 0);
}
function advance(match: Match, seconds: number) { for (let t = 0; t < Math.ceil(seconds / DT); t++) match.step(DT); }
function score(match: Match, team: number) {
  const ball = match.ball!, goal = ball.attackGoal(team);
  Object.assign(ball, { x: goal.x, y: goal.y + (team === 0 ? 0.5 : -0.5), vx: 0, vy: team === 0 ? -8 : 8, deceleration: 0, remaining: 3, carrier: null, lastTouch: team === 0 ? 0 : 3 });
  for (let i = 0; i < 30 && ball.pauseRemaining === 0 && !match.result; i++) match.step(DT);
}

test('all 28 source BrawlBall maps resolve their aperture, six spawns and three original ball themes', () => {
  assert.equal(MAPS.length, 28); assert.equal(new Set(MAPS.map(m => m.LocationTheme)).size, 3);
  for (const arena of MAPS) {
    const match = scenario(arena), ball = match.ball!;
    assert.equal(match.fighters.length, 6); assert.equal(ball.radius, 0.4); assert.equal(ball.range, 8); assert.equal(ball.superRange, 12); assert.equal(ball.speed, 8.33);
    assert.equal(ball.maxScore, 2); assert.equal(ball.respawnSeconds, 7);
    assert.deepEqual(ball.goals.map(g => [g.left, g.right, g.y]), [[7, 14, 4], [7, 14, 29]]);
    assert.equal(match.grid.spawns.get('6')?.length, 3); assert.equal(match.grid.spawns.get('7')?.length, 3);
    const theme = DATA.themes.find(t => t.source.Name === arena.LocationTheme)!;
    assert.ok(theme.models.CarryableModel);
    assert.equal(readFileSync(new URL(`../public${DATA.environmentModels[theme.models.CarryableModel]}`, new URL("../../", import.meta.url))).subarray(0, 4).toString(), 'glTF');
  }
  assert.throws(() => new Match({ ...DATA, build: { ...DATA.build, sha: 'other' } }, OPEN, 'shelly', 'Normal'), /APK build/);
  assert.throws(() => new BrawlBall(DATA, new Grid(['.....', '.....', '.....'], DATA.tiles)), /goal depth/);
});

test('carrying replaces the character attack with a kick and validates resources and aim atomically', () => {
  const match = scenario(); acquire(match);
  const ball = match.ball!, p = match.player;
  assert.equal(match.attack(p, { x: NaN, y: 0 }, false), false); assert.equal(p.ammo, 3); assert.equal(ball.carrier, 0);
  assert.equal(match.attack(p, { x: 15.5, y: 16.5 }, true), false); assert.equal(ball.carrier, 0);
  assert.equal(match.attack(p, { x: 15.5, y: 16.5 }, false), true);
  assert.equal(p.ammo, 2); assert.equal(ball.carrier, null); assert.equal(ball.remaining, 8); assert.equal(match.bullets.length, 0); assert.equal(p.burst, null);
  assert.equal(match.events.at(-1)?.visual?.name, DATA.brawlBall!.carryable.ThrowEffect);
  acquire(match); p.superCharge = 1;
  assert.equal(match.attack(p, { x: 15.5, y: 16.5 }, true), true); assert.equal(p.superCharge, 0); assert.equal(ball.remaining, 12); assert.equal(p.ammo, 2 + DT / 1.5);
});

test('the same integrator drives a finite ricochet preview and the kicked ball; it stops instead of tunneling through a wall', () => {
  const rows = OPEN.rows.map((r, y) => y === 16 ? r.slice(0, 12) + 'I' + r.slice(13) : r);
  const match = scenario({ ...OPEN, rows }); acquire(match);
  const ball = match.ball!, p = match.player; p.angle = 0; match.step(DT);
  const preview = ball.preview(p, { x: 20, y: p.y }, false);
  assert.ok(preview.some((point, i) => i && point.x < preview[i - 1].x));
  assert.equal(match.attack(p, { x: 20, y: p.y }, false), true);
  Object.assign(p, { x: 3, y: 24 });
  for (let i = 1; i < preview.length; i++) { ball.step(1 / 30, [], () => {}); assert.ok(distance(ball, preview[i]) < 1e-8); assert.ok(ball.x + ball.radius <= 12); }
  for (let i = 0; i < 120; i++) ball.step(DT, [], () => {});
  assert.equal(ball.vx, 0); assert.equal(ball.vy, 0); assert.ok([ball.x, ball.y].every(Number.isFinite));
});

test('death and stun drop possession; seven-second secondary respawn keeps the source spawn channel', () => {
  const match = scenario(); acquire(match); const p = match.player;
  match.damage(p, p.maxHp * 2, 3); assert.equal(match.ball!.carrier, null); assert.equal(p.respawn, 7);
  advance(match, 6.9); assert.equal(p.hp, 0); advance(match, 0.2); assert.ok(p.hp > 0);
  assert.ok(match.grid.spawns.get('6')!.some(point => distance(point, p) < 0.01));
  acquire(match); p.statuses.push({ source: { FullStun: 'true' }, owner: 3, ultimate: false, remaining: 1, tick: 0, damage: 0, healing: 0, chargeScale: 1 });
  match.step(DT); assert.equal(match.ball!.carrier, null);
});

test('a pressured bot passes to an open teammate further toward the opposing goal', () => {
  const match = scenario(), carrier = match.fighters[1], receiver = match.player, enemy = match.fighters[3];
  Object.assign(carrier, { x: 10.5, y: 20.5, cooldown: 0 });
  Object.assign(receiver, { x: 10.5, y: 15.5 });
  Object.assign(enemy, { x: 11.5, y: 20.5 });
  Object.assign(match.ball!, { x: 10.5, y: 20, carrier: carrier.id, lastTouch: carrier.id });
  match.step(DT);
  assert.equal(match.ball!.carrier, null); assert.ok(match.ball!.vy < 0);
  assert.equal(carrier.ammo, 2); assert.ok(match.events.some(event => event.type === 'ball-kick' && event.team === 0));
  advance(match, 1); assert.equal(match.ball!.carrier, receiver.id);
});

test('goals pause play, clear transient combat on restart, preserve destroyed terrain and end at two', () => {
  const match = scenario(); match.player.superCharge = 0.6;
  match.grid.cells[10][10] = 'Y'; match.grid.destroy(10.5, 10.5);
  score(match, 0); assert.deepEqual(match.score, [1, 0]); assert.equal(Boolean(match.result), false); assert.ok(match.ball!.pauseRemaining > 0);
  const time = match.time; assert.equal(match.attack(match.player, match.ball!, false), false);
  advance(match, 1); assert.equal(match.time, time);
  advance(match, 1.6); assert.equal(match.ball!.pauseRemaining, 0); assert.equal(match.ball!.carrier, null); assert.deepEqual({ x: match.ball!.x, y: match.ball!.y }, match.ball!.center);
  assert.equal(match.grid.code(10.5, 10.5), '.'); assert.ok(match.presentationTime > match.time + 2.4);
  assert.equal(match.player.superCharge, 0.6); assert.equal(match.player.hp, match.player.maxHp);
  score(match, 0); assert.equal(Boolean(match.result), false); advance(match, BALL_POLICY.goalPauseSeconds + DT);
  assert.equal(match.result?.victory, true); assert.equal(match.result?.mode, 'BrawlBall'); assert.deepEqual(match.score, [2, 0]);
  assert.ok(readHistoryEntry({ ...match.result!, brawler: 'shelly', date: new Date().toISOString() }));
});

test('a tied regulation clock opens golden-goal overtime and destroys breakable terrain; a leader or final tie finishes', () => {
  const match = scenario(); match.grid.cells[16][11] = 'Y'; match.grid.cells[17][11] = 'I'; match.time = match.timeLimit;
  match.step(DT); assert.equal(match.ball!.overtime, true); assert.equal(match.grid.code(11.5, 16.5), '.'); assert.equal(match.grid.code(11.5, 17.5), 'I'); assert.equal(match.grid.code(0.5, 0.5), 'J');
  assert.ok(Math.abs(match.ball!.clock(match.time) - BALL_POLICY.overtimeSeconds) < 0.001);
  score(match, 1); advance(match, BALL_POLICY.goalPauseSeconds + DT); assert.equal(match.result?.team, 1); assert.deepEqual(match.score, [0, 1]);
  const leader = scenario(); leader.score[0] = 1; leader.time = leader.timeLimit; leader.step(DT); assert.equal(leader.result?.victory, true); assert.equal(leader.ball!.overtime, false);
  const draw = scenario(); draw.time = draw.timeLimit; draw.step(DT); draw.time = draw.timeLimit; draw.step(DT); assert.equal(draw.result?.team, -1);
});

test('the source EventSlot1 milestone unlocks only BrawlBall once, without granting a currency fallback', () => {
  const milestones = JSON.parse(readFileSync(new URL('../../../public/assets/native/trophy_world_common/data.json', import.meta.url), 'utf8')).milestones;
  let ledger = readProgression(undefined)!;
  for (const i of [1, 2, 3]) ledger = claimReward(ledger, milestones, i, 20);
  const before = structuredClone(ledger.balances);
  assert.equal(modeUnlocked('BrawlBall', ledger), false); assert.equal(modeUnlocked('GemGrab', ledger), true);
  ledger = claimReward(ledger, milestones, 4, 20);
  assert.equal(modeUnlocked('BrawlBall', ledger), true); assert.deepEqual(ledger.balances, before); validateLedger(ledger, milestones);
  assert.throws(() => claimReward(ledger, milestones, 4, 20), /previous reward/);
  const foreign = structuredClone(milestones); foreign[4].RewardExtraData = '2'; assert.throws(() => validateLedger(ledger, foreign), /invalid/);
});
