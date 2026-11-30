import type { Grid } from '../arena/grid';
import { clamp, direction, distance } from '../core/math';
import type { Fighter, GameData, Vec } from '../core/types';
import { sourceFlag } from '../combat/combat-source';

export const BALL_BUILD = { sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', mode: 'BrawlBall', carryable: 'LaserBall', unitsPerTile: 300, rangeUnitsPerTile: 3 } as const;
export const BALL_POLICY = { integrationStep: 0.08, pickupPadding: 0.15, recatchSeconds: 0.35, goalPauseSeconds: 2.5, overtimeSeconds: 60, minimumSpeed: 0.02, renderId: -100, carryOffset: 0.65, botShootMargin: 0.8, botSupportOffset: 2.5, botPassAdvance: 2, botPressureRange: 3 } as const;

interface Motion extends Vec { vx: number; vy: number; remaining: number; deceleration: number }
export interface BallGoal { team: number; x: number; left: number; right: number; y: number }
export interface BallScore { team: number; scorer: number | null }

function requiredNumber(value: string | undefined, label: string) {
  const n = Number(value);
  if (!value || !Number.isFinite(n) || n <= 0) throw new Error(`Brawl Ball source value is unresolved: ${label}`);
  return n;
}

export class BrawlBall implements Motion {
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  remaining = 0;
  deceleration = 0;
  carrier: number | null = null;
  lastTouch: number | null = null;
  ignored: number | null = null;
  pickupLock = 0;
  pauseRemaining = 0;
  lastGoal: BallScore | null = null;
  overtime = false;
  overtimeAt: number | null = null;
  rotation = 0;
  superShot = false;
  shotId = 0;
  readonly goals: BallGoal[];
  readonly radius: number;
  readonly range: number;
  readonly superRange: number;
  readonly speed: number;
  readonly respawnSeconds: number;
  readonly maxScore: number;
  readonly regulationSeconds: number;
  readonly cooldown: number;
  readonly center: Vec;

  constructor(readonly data: GameData, readonly grid: Grid) {
    const source = data.brawlBall;
    if (data.build.sha !== BALL_BUILD.sha || !source || source.mode.ShortName !== BALL_BUILD.mode || source.mode.ModeCarryable !== BALL_BUILD.carryable || source.character.CarryableType !== BALL_BUILD.carryable) throw new Error('Brawl Ball data does not match the supplied APK build');
    this.radius = requiredNumber(source.character.CollisionRadius, 'CollisionRadius') / BALL_BUILD.unitsPerTile;
    this.range = requiredNumber(source.weapon.CastingRange, 'CastingRange') / BALL_BUILD.rangeUnitsPerTile;
    this.superRange = requiredNumber(source.ultimate.CastingRange, 'ultimate CastingRange') / BALL_BUILD.rangeUnitsPerTile;
    this.speed = requiredNumber(source.projectile.Speed, 'projectile Speed') / BALL_BUILD.unitsPerTile;
    this.respawnSeconds = requiredNumber(source.mode.RespawnSeconds, 'RespawnSeconds');
    this.maxScore = requiredNumber(source.mode.MaxScore, 'MaxScore');
    this.regulationSeconds = requiredNumber(source.mode.BattleTicks, 'BattleTicks');
    this.cooldown = (requiredNumber(source.weapon.Cooldown, 'Cooldown') + requiredNumber(source.weapon.ActiveTime, 'ActiveTime')) / 1000;
    this.goals = [this.goal(false), this.goal(true)];
    this.center = grid.nearestOpen({ x: grid.width / 2, y: grid.height / 2 });
    this.x = this.center.x; this.y = this.center.y;
  }

  private goal(bottom: boolean): BallGoal {
    const edge = this.grid.cells[bottom ? this.grid.height - 1 : 0];
    const openings = edge.flatMap((code, x) => this.grid.definitions.get(code)?.BlocksMovement === 'true' ? [] : [x]);
    if (!openings.length || openings.some((x, i) => x !== openings[0] + i)) throw new Error('Brawl Ball goal aperture is unresolved');
    let depth = 0;
    while (depth < this.grid.height / 2) {
      const row = this.grid.cells[bottom ? this.grid.height - 1 - depth : depth];
      if (row.some((code, x) => (x < openings[0] || x > openings.at(-1)!) && this.grid.definitions.get(code)?.BlocksMovement !== 'true')) break;
      depth++;
    }
    if (!depth || depth >= this.grid.height / 2) throw new Error('Brawl Ball goal depth is unresolved');
    return { team: bottom ? 0 : 1, x: (openings[0] + openings.at(-1)! + 1) / 2, left: openings[0], right: openings.at(-1)! + 1, y: bottom ? this.grid.height - depth : depth };
  }

  attackGoal(team: number) { return this.goals.find(goal => goal.team !== team)!; }
  heldBy(fighter: Fighter) { return this.carrier === fighter.id; }
  canCarry(fighter: Fighter) { return fighter.hp > 0 && !fighter.dash && !fighter.burst && !fighter.statuses.some(status => sourceFlag(status.source.FullStun) || sourceFlag(status.source.Stasis)); }

  reset() {
    Object.assign(this, this.center, { vx: 0, vy: 0, remaining: 0, deceleration: 0, carrier: null, ignored: null, pickupLock: 0, lastTouch: null, pauseRemaining: 0, superShot: false });
  }

  drop(fighter: Fighter) {
    if (!this.heldBy(fighter)) return;
    const point = this.grid.fits(this.x, this.y, this.radius) ? this : this.grid.nearestOpen(fighter);
    this.x = point.x; this.y = point.y;
    this.carrier = null; this.vx = this.vy = this.remaining = 0;
    this.superShot = false;
    this.ignored = fighter.id; this.pickupLock = BALL_POLICY.recatchSeconds;
  }

  kick(fighter: Fighter, aim: Vec, ultimate: boolean) {
    if (!this.heldBy(fighter) || !this.canCarry(fighter) || this.pauseRemaining > 0 || ![aim.x, aim.y].every(Number.isFinite) || distance(fighter, aim) < 0.001) return false;
    const angle = direction(fighter, aim), range = ultimate ? this.superRange : this.range;
    this.carrier = null; this.lastTouch = fighter.id;
    this.ignored = fighter.id; this.pickupLock = BALL_POLICY.recatchSeconds;
    this.vx = Math.cos(angle) * this.speed; this.vy = Math.sin(angle) * this.speed;
    this.remaining = range; this.deceleration = this.speed ** 2 / (2 * range);
    this.superShot = ultimate; this.shotId++;
    return true;
  }

  private crossing(before: Vec, after: Vec): BallGoal | null {
    for (const goal of this.goals) {
      const line = goal.y + (goal.team === 0 ? this.radius : -this.radius);
      if (!(goal.team === 0 ? before.y < line && after.y >= line : before.y > line && after.y <= line)) continue;
      const t = (line - before.y) / (after.y - before.y), x = before.x + (after.x - before.x) * t;
      if (x - this.radius >= goal.left && x + this.radius <= goal.right) return goal;
    }
    return null;
  }

  private integrate(motion: Motion, dt: number): BallGoal | null {
    const speed = Math.hypot(motion.vx, motion.vy);
    if (speed < BALL_POLICY.minimumSpeed || motion.remaining <= 0) { motion.vx = motion.vy = 0; return null; }
    const travel = Math.min(motion.remaining, Math.max(0, speed * dt - motion.deceleration * dt * dt / 2));
    const steps = Math.max(1, Math.ceil(travel / BALL_POLICY.integrationStep));
    for (let i = 0; i < steps; i++) {
      const before = { x: motion.x, y: motion.y }, dx = motion.vx / speed * travel / steps, dy = motion.vy / speed * travel / steps;
      if (this.grid.fits(motion.x + dx, motion.y, this.radius)) motion.x += dx; else motion.vx *= -1;
      if (this.grid.fits(motion.x, motion.y + dy, this.radius)) motion.y += dy; else motion.vy *= -1;
      const goal = this.crossing(before, motion);
      if (goal) return goal;
    }
    motion.remaining = Math.max(0, motion.remaining - travel);
    const ratio = Math.max(0, speed - motion.deceleration * dt) / speed;
    motion.vx *= ratio; motion.vy *= ratio;
    return null;
  }

  preview(fighter: Fighter, aim: Vec, ultimate: boolean): Vec[] {
    const angle = direction(fighter, aim), range = ultimate ? this.superRange : this.range;
    const motion: Motion = { x: this.x, y: this.y, vx: Math.cos(angle) * this.speed, vy: Math.sin(angle) * this.speed, remaining: range, deceleration: this.speed ** 2 / (2 * range) };
    const points: Vec[] = [{ x: motion.x, y: motion.y }];
    for (let i = 0; i < 120 && motion.remaining > 0.001 && Math.hypot(motion.vx, motion.vy) > BALL_POLICY.minimumSpeed; i++) {
      const goal = this.integrate(motion, 1 / 30);
      points.push({ x: motion.x, y: motion.y });
      if (goal) break;
    }
    return points;
  }

  step(dt: number, fighters: readonly Fighter[], caught: (fighter: Fighter) => void): BallScore | null {
    this.pickupLock = Math.max(0, this.pickupLock - dt);
    const before = { x: this.x, y: this.y };
    let carrier = fighters.find(f => this.heldBy(f));
    if (carrier && !this.canCarry(carrier)) { this.drop(carrier); carrier = undefined; }
    let goal: BallGoal | null = null;
    if (carrier) {
      const candidate = { x: carrier.x + Math.cos(carrier.angle) * BALL_POLICY.carryOffset, y: carrier.y + Math.sin(carrier.angle) * BALL_POLICY.carryOffset };
      const point = this.grid.fits(candidate.x, candidate.y, this.radius) ? candidate : carrier;
      this.x = point.x; this.y = point.y;
      goal = this.crossing(before, this);
    } else goal = this.integrate(this, dt);
    this.rotation += distance(before, this) / this.radius;
    if (goal) {
      this.lastGoal = { team: 1 - goal.team, scorer: this.lastTouch };
      this.carrier = null; this.vx = this.vy = this.remaining = 0;
      this.pauseRemaining = BALL_POLICY.goalPauseSeconds;
      return this.lastGoal;
    }
    if (!carrier) {
      const candidates = fighters.filter(f => this.canCarry(f) && !(this.pickupLock > 0 && this.ignored === f.id) && distance(f, this) <= this.radius + Number(f.brawler.character.CollisionRadius) / BALL_BUILD.unitsPerTile + BALL_POLICY.pickupPadding && this.grid.lineClear(f, this)).sort((a, b) => distance(a, this) - distance(b, this) || a.id - b.id);
      if (candidates[0]) { this.carrier = candidates[0].id; this.lastTouch = candidates[0].id; this.vx = this.vy = this.remaining = 0; caught(candidates[0]); }
    }
    return null;
  }

  beginOvertime(time: number) {
    this.overtime = true; this.overtimeAt = time;
    this.grid.cells.forEach((row, y) => row.forEach((_, x) => this.grid.destroy(x + 0.5, y + 0.5)));
  }

  clock(time: number) { return Math.max(0, (this.overtimeAt === null ? this.regulationSeconds : this.overtimeAt + BALL_POLICY.overtimeSeconds) - time); }
  advancePause(dt: number) { this.pauseRemaining = clamp(this.pauseRemaining - dt, 0, BALL_POLICY.goalPauseSeconds); return this.pauseRemaining === 0; }
}
