import { RULES } from './config';
import { resolveAimPoint, resolvePlayerFacing } from './player-facing';
import { attackEffectBinding } from '../combat/attack-effects';
import { boltWeaponPlan, boltWeaponModifier } from '../combat/bolt-weapon';
import { SUMMON_SOURCE, summonAttackPoint } from '../combat/summon-source';
import { PROJECTILE_TRAIL_SOURCE } from '../combat/projectile-trails-source';
import { statusSuperPlan, statusMoveSpeed, statusShieldDamage, STATUS_SUPERS, STATUS_SUPER_POLICY } from '../combat/status-supers';
import { advanceMovementCharge, movementChargeOrigin, movementChargeParameters, normalSuperChargeUnits, MOVEMENT_CHARGE, type MovementChargeState } from '../combat/movement-charge';
import { eventModifierRules, modifierSuperChargeInput, type EventModifierRules } from '../modes/event-modifiers';
import { BrawlBall, BALL_POLICY } from '../modes/brawl-ball';
import { modeRespawnSeconds } from '../modes/mode-respawn';
import { modeDurationSeconds } from '../modes/mode-duration';
import { shieldSuperPlan } from '../combat/shield-super';
import { invisibilitySuperPlan, type InvisibilitySuperPlan } from '../combat/invisibility-super';
import { Grid } from '../arena/grid';
import { clamp, direction, distance, nearestPoint, number, randomGenerator, segmentCircleContact } from './math';
import { areaDurationSeconds, areaRadii, COMBAT_POLICY, COMBAT_UNITS, projectileAreaDamage, projectileAreaNames, projectileDamageMultiplier, projectileFlightSeconds, sourceFlag, sourceNumber, sourceSeconds, sourceTicks, SUPPORTED_AREA_TYPES, targetCollisionRadius } from '../combat/combat-source';
import type { Area, Arena, Bullet, CombatEvent, Crate, Difficulty, Fighter, GameData, InputState, KillRecord, MatchMode, MatchResult, Mode, Pet, Pickup, Row, TrainingArena, TrainingGroundRuntimeLayout, TrainingTarget, Vec, VisualTrigger } from './types';
import { createTrainingTargets, isTrainingArena, TRAINING_MODE_SOURCE, TrainingDamageMeter, trainingPowerMultiplier, validateTrainingGroundLayout } from '../modes/training-mode';

const EMPTY_INPUT: InputState = { move: { x: 0, y: 0 }, aim: null, shoot: false, super: false, auto: false };
const BOT_NAMES = ['Spike', 'Starr', 'Leon', 'BrawlBot', 'Sandy', 'Max', 'Nova', 'Piper', 'Crow'];

function fighterStatMultiplier(fighter: Pick<Fighter, 'power' | 'powerLevel'>) {
  return trainingPowerMultiplier(fighter.powerLevel) * (1 + fighter.power * 0.1);
}

export class Match {
  readonly grid: Grid;
  readonly fighters: Fighter[] = [];
  readonly trainingTargets: TrainingTarget[] = [];
  readonly training: TrainingDamageMeter | null;
  readonly bullets: Bullet[] = [];
  readonly pickups: Pickup[] = [];
  readonly areas: Area[] = [];
  readonly pets: Pet[] = [];
  readonly crates: Crate[] = [];
  readonly events: CombatEvent[] = [];
  readonly random: () => number;
  readonly mode: MatchMode;
  readonly ball: BrawlBall | null;
  readonly respawnSeconds: number;
  readonly regulationSeconds: number;
  readonly ranked: boolean;
  readonly score = [0, 0];
  readonly kills: KillRecord[] = [];
  time = 0;
  presentationTime = 0;
  introPresented = false;
  countdown = RULES.countdownSeconds as number;
  countdownTeam = -1;
  poisonInset = 0;
  result: MatchResult | null = null;
  readonly unresolvedSkills = new Set<string>();
  readonly unresolvedEffects = new Set<string>();
  private readonly areaImmunity = new Map<string, number>();
  private readonly movementCharges = new Map<number, MovementChargeState>();
  private readonly utilitySkills = new Map<string, { owner: number; remaining: number }>();
  readonly skillShields = new Map<number, { skill: Row; remaining: number; percent: number }>();
  readonly skillInvisibility = new Map<number, InvisibilitySuperPlan & { remaining: number }>();
  private nextId = 100;
  private nextGem = 2;
  private poisonTick = 0;
  private playerRank = 0;
  private ballWinner: number | null = null;
  private readonly eventModifiers: EventModifierRules;
  private readonly trainingLayout: TrainingGroundRuntimeLayout | null;

  constructor(readonly data: GameData, readonly arena: Arena | TrainingArena, brawlerId: string, readonly difficulty: Difficulty, seed = Date.now(), playerName = 'Player', ranked = true, trainingLayout?: TrainingGroundRuntimeLayout) {
    if (data.build.version !== SUMMON_SOURCE.build.version || data.build.sha !== SUMMON_SOURCE.build.sha) throw new Error('Summon native constants belong to a different APK build');
    const training = isTrainingArena(arena);
    if (training !== !!trainingLayout) throw new Error(training ? 'Training Ground requires a native world-state layout' : 'Native Training layout cannot be used with another mode');
    if (trainingLayout && isTrainingArena(arena)) validateTrainingGroundLayout(arena, trainingLayout);
    this.trainingLayout = trainingLayout ?? null;
    this.training = training ? new TrainingDamageMeter() : null;
    this.ranked = training ? false : ranked;
    this.eventModifiers = eventModifierRules(data.build, arena.modifierIndices);
    for (const index of this.eventModifiers.unresolved) this.unresolvedEffects.add(`modifier:${index}:gameplay consumer is not ported`);
    this.random = randomGenerator(seed);
    this.mode = arena.GameModeVariation;
    this.grid = new Grid(trainingLayout ? [...trainingLayout.mapRows] : arena.rows, data.tiles);
    this.ball = this.mode === 'BrawlBall' ? new BrawlBall(data, this.grid) : null;
    const respawnMode: Mode | null = arena.GameModeVariation === 'Training' ? null : arena.GameModeVariation;
    this.respawnSeconds = this.ball?.respawnSeconds ?? (training ? TRAINING_MODE_SOURCE.respawnSeconds : modeRespawnSeconds(data.build, respawnMode!));
    this.regulationSeconds = training ? Number.POSITIVE_INFINITY : this.ball?.regulationSeconds ?? modeDurationSeconds(data.build, respawnMode!);
    if (training) this.countdown = 0;
    const player = data.roster.find(b => b.id === brawlerId);
    if (!player) throw new Error(`Unknown brawler: ${brawlerId}`);
    const count = training ? 1 : this.mode === 'Showdown' ? 10 : 6;
    const soloSpawns = (this.grid.spawns.get('1') ?? []).filter(p => this.grid.fits(p.x, p.y));
    for (let id = 0; id < count; id++) {
      const team = this.mode === 'Showdown' ? id : id < 3 ? 0 : 1;
      const brawler = id === 0 ? player : data.roster[Math.floor(this.random() * data.roster.length)];
      const teamSpawns = this.grid.spawns.get(team === 0 ? '1' : '2') ?? [];
      const point = trainingLayout ? trainingLayout.playerSpawn : this.mode === 'Showdown' ? soloSpawns[id] ?? this.grid.nearestOpen({ x: 2 + id % 5 * (this.grid.width - 4) / 4, y: id < 5 ? 2 : this.grid.height - 3 }) : teamSpawns[id % 3] ?? this.grid.nearestOpen({ x: this.grid.width / 2 + (id % 3 - 1) * 3, y: team === 0 ? this.grid.height - 2 : 2 });
      const powerLevel = training && id === 0 ? TRAINING_MODE_SOURCE.maxPowerLevel : 1;
      const maxHp = Math.round(number(brawler.character.Hitpoints) * trainingPowerMultiplier(powerLevel));
      if (maxHp <= 0 || !brawler.weapon.BehaviorType) throw new Error(`Incomplete gameplay schema: ${brawler.name}`);
      this.fighters.push({ ...point, id, team, brawler, name: id === 0 ? playerName : BOT_NAMES[id - 1], hp: maxHp, maxHp, ammo: number(brawler.weapon.MaxCharge, 3), superCharge: training && id === 0 ? TRAINING_MODE_SOURCE.initialSuperCharge : 0, angle: team === 0 ? -Math.PI / 2 : Math.PI / 2, moving: false, lastCombat: -10, cooldown: training ? 0 : this.mode === 'Showdown' ? 1 : 0.5, respawn: 0, shield: RULES.spawnShieldSeconds, gems: 0, kills: 0, deaths: 0, damageDealt: 0, power: 0, powerLevel, attackTime: -10, statuses: [], path: [], nextThink: id * 0.05, target: null, burst: null, dash: null });
    }
    if (trainingLayout) this.trainingTargets.push(...createTrainingTargets(data, trainingLayout.targets));
    for (const fighter of this.fighters) this.chargeMovement(fighter, 0);
    if (this.mode === 'Showdown') {
      for (const p of this.grid.spawns.get('4') ?? []) this.addCrate(p);
      if (!this.crates.length) for (let i = 0; i < 24; i++) {
        const p = this.grid.nearestOpen({ x: 3 + this.random() * (this.grid.width - 6), y: 3 + this.random() * (this.grid.height - 6) });
        if (this.crates.every(c => distance(c, p) > 1.5) && this.fighters.every(f => distance(f, p) > 2)) this.addCrate(p);
      }
    }
  }

  get player() { return this.fighters[0]; }
  get alive() { return this.fighters.filter(f => f.hp > 0); }
  get trainingDps() { return this.training?.read(this.time) ?? 0; }
  get timeLimit() { return this.ball?.overtimeAt != null ? this.ball.overtimeAt + BALL_POLICY.overtimeSeconds : this.regulationSeconds; }
  private addCrate(p: Vec) { this.crates.push({ ...p, id: this.nextId++, hp: RULES.crateHealth, maxHp: RULES.crateHealth }); }
  private emit(type: CombatEvent['type'], p: Vec, value = 0, team = 0, visual?: VisualTrigger) {
    this.events.push({ x: p.x, y: p.y, id: this.nextId++, type, value, team, time: this.time, presentationTime: this.presentationTime, ...(visual ? { visual } : {}) });
    if (this.events.length > RULES.maxEvents) this.events.shift();
  }

  visible(observer: Fighter, other: Fighter) {
    const invisible = this.skillInvisibility.get(other.id);
    if (invisible && other.team !== observer.team && !this.fighters.some(f =>
      f.team === observer.team && f.hp > 0 && distance(f, other) * RULES.unitsPerTile < invisible.seeDistanceSourceUnits)) return false;
    return other.hp > 0 && (other.team === observer.team || !this.grid.forest(other.x, other.y) || this.time - other.lastCombat < 1.5 || this.fighters.some(f => f.team === observer.team && f.hp > 0 && distance(f, other) < 2.5));
  }

  step(dt: number, input: InputState = EMPTY_INPUT) {
    if (this.result) return;
    dt = clamp(dt, 0, 0.05);
    this.presentationTime += dt;
    if (this.ball && this.ball.pauseRemaining > 0) {
      if (this.ball.advancePause(dt)) {
        if (this.ballWinner !== null) this.finish(this.ballWinner, this.ballWinner === this.player.team, this.ballWinner === this.player.team ? 1 : 2);
        else this.resetBallRound();
      }
      return;
    }
    this.time += dt;
    for (const [id, state] of this.skillInvisibility) {
      if (state.remaining <= dt + COMBAT_POLICY.epsilon || !this.fighters.some(f => f.id === id && f.hp > 0)) this.skillInvisibility.delete(id);
      else state.remaining -= dt;
    }
    for (const [id, state] of this.skillShields) {
      if (state.remaining <= dt + COMBAT_POLICY.epsilon || !this.fighters.some(f => f.id === id && f.hp > 0)) this.skillShields.delete(id);
      else state.remaining -= dt;
    }
    for (const [key, state] of this.utilitySkills) {
      const owner=this.fighters.find(f=>f.id===state.owner);
      if (state.remaining <= dt || !owner || owner.hp <= 0) this.utilitySkills.delete(key);
      else state.remaining -= dt;
    }
    if (this.mode === 'Showdown') this.poisonInset = Math.min(this.grid.width / 2 - 1, Math.max(0, (this.time - RULES.poisonStart) / RULES.poisonStepSeconds));
    for (const fighter of this.fighters) {
      if (fighter.hp <= 0) {
        if (this.mode !== 'Showdown') {
          fighter.respawn -= dt;
          if (fighter.respawn <= 0) this.respawn(fighter);
        }
        continue;
      }
      fighter.shield = Math.max(0, fighter.shield - dt);
      fighter.cooldown = Math.max(0, fighter.cooldown - dt);
      if (!fighter.burst) fighter.ammo = Math.min(number(fighter.brawler.weapon.MaxCharge, 3), fighter.ammo + dt / (number(fighter.brawler.weapon.RechargeTime, 1500) / 1000));
      if (this.time - fighter.lastCombat >= RULES.healingDelay && fighter.hp < fighter.maxHp) fighter.hp = Math.min(fighter.maxHp, fighter.hp + fighter.maxHp * RULES.healingPerSecond * dt);
      this.stepStatuses(fighter, dt);
      if (fighter.hp <= 0) continue;
      if (fighter.dash) this.moveDash(fighter, dt);
      else if (fighter.id === 0) this.playerStep(fighter, dt, input);
      else this.botStep(fighter, dt);
      this.chargeMovement(fighter, dt);
      this.burstStep(fighter, dt);
    }
    this.stepTrainingTargets(dt);
    this.stepBullets(dt);
    this.stepPets(dt);
    this.stepAreas();
    this.stepPickups(dt);
    if (this.ball) {
      const goal = this.ball.step(dt, this.fighters, fighter => this.emit('ball-catch', fighter, 0, fighter.team, { kind: 'effect', name: this.data.brawlBall!.carryable[fighter.id === 0 ? 'PickupEffectSelf' : 'PickupEffectOther'], trigger: 'Effect', angle: fighter.angle, ownerId: fighter.id }));
      if (goal) {
        this.score[goal.team]++;
        this.emit('goal', this.ball, goal.scorer ?? -1, goal.team, { kind: 'effect', name: this.data.brawlBall!.character.DeathEffect, trigger: 'Effect', angle: 0, ownerId: goal.scorer ?? undefined });
        this.bullets.length = this.areas.length = this.pets.length = this.pickups.length = 0;
        for (const f of this.fighters) { f.moving = false; f.attackTime = -10; }
        if (this.score[goal.team] >= this.ball.maxScore || this.ball.overtime) this.ballWinner = goal.team;
      }
    }
    if (this.mode === 'Showdown') this.stepPoison(dt);
    if (this.mode === 'GemGrab' && this.time >= this.nextGem) {
      this.nextGem += RULES.gemInterval;
      const p = this.grid.nearestOpen({ x: this.grid.width / 2, y: this.grid.height / 2 });
      const angle = this.random() * Math.PI * 2;
      this.pickups.push({ id: this.nextId++, x: p.x + Math.cos(angle) * 0.8, y: p.y + Math.sin(angle) * 0.8, kind: 'gem', amount: 1, age: 0 });
    }
    if (!this.result && !this.ball?.pauseRemaining) this.stepWin(dt);
  }

  private move(fighter: Fighter | Pet, dx: number, dy: number) {
    const radius = 'brawler' in fighter ? clamp(number(fighter.brawler.character.CollisionRadius, 120) / RULES.unitsPerTile, 0.25, 0.48) : 0.35;
    const oldX = fighter.x;
    const oldY = fighter.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.15));
    for (let i = 0; i < steps; i++) {
      if (this.grid.fits(fighter.x + dx / steps, fighter.y, radius) && !this.crates.some(c => c.hp > 0 && distance({ x: fighter.x + dx / steps, y: fighter.y }, c) < radius + 0.4)) fighter.x += dx / steps;
      if (this.grid.fits(fighter.x, fighter.y + dy / steps, radius) && !this.crates.some(c => c.hp > 0 && distance({ x: fighter.x, y: fighter.y + dy / steps }, c) < radius + 0.4)) fighter.y += dy / steps;
    }
    if ('moving' in fighter) fighter.moving = Math.hypot(fighter.x - oldX, fighter.y - oldY) > 0.001;
  }

  private chargeMovement(fighter: Fighter, dt: number) {
    try {
      const parameters = movementChargeParameters(this.data.build, fighter.brawler);
      if (!parameters) { this.movementCharges.delete(fighter.id); return; }
      const state = this.movementCharges.get(fighter.id);
      if (!state) { this.movementCharges.set(fighter.id, movementChargeOrigin(fighter)); return; }
      const next = advanceMovementCharge(state, fighter, dt, parameters);
      this.movementCharges.set(fighter.id, next);
      const units = modifierSuperChargeInput(next.units, this.eventModifiers.fastSuperCharge);
      fighter.superCharge = Math.min(1, fighter.superCharge + units / MOVEMENT_CHARGE.chargeCapacity);
    } catch (error) {
      this.movementCharges.delete(fighter.id);
      this.unresolvedEffects.add(`movement-charge:${fighter.id}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private speed(f: Fighter) {
    return statusMoveSpeed(number(f.brawler.character.Speed, 750), f.statuses) / RULES.unitsPerTile;
  }

  private playerStep(f: Fighter, dt: number, input: InputState) {
    if (f.statuses.some(status => sourceFlag(status.source.FullStun) || sourceFlag(status.source.Stasis))) { f.moving = false; return; }
    const length = Math.max(1, Math.hypot(input.move.x, input.move.y));
    const oldX = f.x, oldY = f.y;
    this.move(f, input.move.x / length * this.speed(f) * dt, input.move.y / length * this.speed(f) * dt);
    // Movement never changes the independent aimed direction. Existing volleys
    // keep their stored shot angle, but a fresh aim controls the visible body.
    const attackAngle = f.burst?.angle ?? (this.time - f.attackTime < 0.25 ? f.angle : undefined);
    const aimedPoint = resolveAimPoint(f, input.aim, input.aimOffset);
    const aimDelta = aimedPoint ? { x: aimedPoint.x - f.x, y: aimedPoint.y - f.y } : null;
    f.angle = resolvePlayerFacing(f.angle, { x: f.x - oldX, y: f.y - oldY }, aimDelta, attackAngle);
    let aim = aimedPoint ?? { x: f.x + Math.cos(f.angle) * 7, y: f.y + Math.sin(f.angle) * 7 };
    if (input.auto) {
      const candidates: Vec[] = [...this.fighters.filter(o => o.team !== f.team && this.visible(f, o) && this.grid.lineClear(f, o)), ...this.trainingTargets.filter(o => o.hp > 0 && o.team !== f.team && this.grid.lineClear(f, o)), ...this.crates.filter(c => c.hp > 0)];
      aim = nearestPoint(f, candidates) ?? aim;
      if (this.ball?.heldBy(f)) aim = this.ball.attackGoal(f.team);
    }
    if (input.super) this.attack(f, aim, true);
    else if (input.shoot || input.auto) this.attack(f, aim, false);
  }

  private botStep(f: Fighter, dt: number) {
    if (f.statuses.some(status => sourceFlag(status.source.FullStun) || sourceFlag(status.source.Stasis))) { f.moving = false; return; }
    if (this.ball) { this.ballBotStep(f, dt); return; }
    const settings = RULES.difficulties[this.difficulty];
    const enemy = nearestPoint(f, this.fighters, o => o.team !== f.team && this.visible(f, o));
    const range = number(f.brawler.weapon.CastingRange) / 3;
    const thrower = f.brawler.projectile.Indirect === 'true';
    if (this.time >= f.nextThink) {
      f.nextThink = this.time + RULES.botThinkSeconds + this.random() * settings.reaction;
      let target: Vec = { x: this.grid.width / 2, y: this.grid.height / 2 };
      const pickup = nearestPoint(f, this.pickups, p => p.kind === (this.mode === 'Showdown' ? 'power' : 'gem'));
      if (pickup) target = pickup;
      if (this.mode === 'Showdown') {
        const crate = nearestPoint(f, this.crates, c => c.hp > 0);
        if (crate && !pickup && (!enemy || distance(f, enemy) > 7)) target = crate;
      }
      if (enemy) {
        const d = distance(f, enemy);
        if (f.hp < f.maxHp * 0.3 || d < Math.min(range * 0.5, 3)) target = { x: f.x + (f.x - enemy.x) * 1.4, y: f.y + (f.y - enemy.y) * 1.4 };
        else if (d < range * 0.85 && (thrower || this.grid.lineClear(f, enemy))) target = { x: f.x + Math.cos(this.time + f.id) * 1.8, y: f.y + Math.sin(this.time + f.id) * 1.8 };
        else if (!pickup) target = enemy;
      }
      if (this.mode === 'GemGrab' && f.gems >= 5 && this.countdownTeam === f.team) target = { x: this.grid.width / 2, y: f.team === 0 ? this.grid.height - 4 : 4 };
      if (this.mode === 'Showdown') {
        const inset = this.poisonInset + 2;
        target = { x: clamp(target.x, inset, this.grid.width - inset), y: clamp(target.y, inset, this.grid.height - inset) };
      }
      f.target = target;
      f.path = this.grid.path(f, target);
    }
    const next = f.path[0];
    f.moving = false;
    if (next) {
      const d = distance(f, next);
      if (d < 0.15) f.path.shift();
      else this.move(f, (next.x - f.x) / d * this.speed(f) * dt, (next.y - f.y) / d * this.speed(f) * dt);
    }
    const target = enemy && distance(f, enemy) < range + 0.5 ? enemy : nearestPoint(f, this.crates, c => c.hp > 0 && distance(f, c) < range);
    if (target && (thrower || this.grid.lineClear(f, target)) && f.hp > 0) {
      const aim = { x: target.x + (this.random() - 0.5) * settings.accuracy * 6, y: target.y + (this.random() - 0.5) * settings.accuracy * 6 };
      f.angle = direction(f, aim);
      if (f.superCharge >= 1 && enemy && distance(f, enemy) < number(f.brawler.super.CastingRange, 21) / 3) this.attack(f, aim, true);
      else if (f.hp > f.maxHp * 0.25 || distance(f, target) < 4) this.attack(f, aim, false);
    } else if (next) f.angle = direction(f, next);
  }

  attack(f: Fighter, aim: Vec, ultimate: boolean) {
    if (f.statuses.some(status => sourceFlag(status.source.FullStun) || sourceFlag(status.source.Stasis) || ultimate && sourceFlag(status.source.Silence))) return false;
    if (f.hp <= 0 || f.cooldown > 0 || f.burst || f.dash || (ultimate ? f.superCharge < 1 : f.ammo < 1)) return false;
    if (this.ball?.pauseRemaining || this.result) return false;
    if (this.ball?.heldBy(f)) {
      if (!this.ball.kick(f, aim, ultimate)) return false;
      this.breakInvisibilityOnAttack(f);
      if (ultimate) f.superCharge = 0; else f.ammo -= 1;
      f.shield = 0; f.lastCombat = f.attackTime = this.time;
      f.angle = direction(f, aim); f.cooldown = this.ball.cooldown;
      this.emit('ball-kick', f, ultimate ? 1 : 0, f.team, { kind: 'effect', name: this.data.brawlBall!.carryable[ultimate ? 'ThrowEffectUlti' : 'ThrowEffect'], trigger: 'Effect', angle: f.angle, ownerId: f.id });
      return true;
    }
    const skill = ultimate ? f.brawler.super : f.brawler.weapon;
    if (ultimate && skill.BehaviorType === 'Shield') return this.shieldSkill(f, aim);
    if (ultimate && skill.BehaviorType === 'Invisibility') return this.invisibilitySkill(f, aim);
    if (['AreaBuff', 'StatusEffect'].includes(skill.BehaviorType)) return this.utilitySkill(f, aim, ultimate);
    if (!['Attack', 'Charge', 'RapidFireArea'].includes(skill.BehaviorType)) {
      this.unresolvedSkills.add(skill.Name);
      return false;
    }
    if (!this.validateAttackEffect(f, ultimate, aim)) return false;
    this.breakInvisibilityOnAttack(f);
    f.shield = 0;
    f.lastCombat = this.time;
    f.attackTime = this.time;
    f.angle = direction(f, aim);
    f.cooldown = number(skill.Cooldown, 250) / 1000 + number(skill.ActiveTime, 150) / 1000;
    if (ultimate) {
      f.superCharge = 0;
      this.emit('super', f, 0, f.team);
    } else f.ammo -= 1;
    this.attackVisual(f, ultimate, 'UseEffect');
    if (skill.BehaviorType === 'Charge') {
      this.attackVisual(f, ultimate, 'AttackEffect');
      const range = number(skill.CastingRange) / 3;
      const remaining = skill.AlwaysCastAtMaxRange === 'true' ? range : Math.min(distance(f, aim), range);
      const impact = this.data.areas.find(a => a.Name === skill.AreaEffectObject);
      f.dash = { remaining, speed: number(skill.ChargeSpeed, 2000) / RULES.unitsPerTile, damage: (number(skill.Damage) || number(impact?.Damage)) * fighterStatMultiplier(f), hit: new Set(), jump: /Jump/.test(skill.ChargeType), origin: { x: f.x, y: f.y }, ultimate, destroysWalls: skill.ChargeType === 'Destroy' || f.brawler.id === 'bull' && ultimate || f.brawler.id === 'elprimo' && ultimate, impactRadius: impact?.Radius ? number(impact.Radius) / RULES.unitsPerTile : undefined };
      return true;
    }
    const count = Math.max(1, Math.floor(number(skill.ActiveTime, 150) / number(skill.MsBetweenAttacks, 100)));
    f.burst = { remaining: count, timer: 0, angle: f.angle, super: ultimate, aim: { ...aim } };
    return true;
  }

  private validateAttackEffect(f: Fighter, ultimate: boolean, aim: Vec) {
    try {
      if (![f.x, f.y, aim.x, aim.y].every(Number.isFinite)) throw new Error('Invalid attack aim/origin');
      attackEffectBinding(this.data, f.brawler, ultimate ? 'super' : 'weapon');
      return true;
    } catch (error) { this.unresolvedEffects.add(`attack:${f.brawler.id}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`); return false; }
  }

  private breakInvisibilityOnAttack(f: Fighter) {
    if (this.skillInvisibility.get(f.id)?.breakOnAttack) this.skillInvisibility.delete(f.id);
  }

  private invisibilitySkill(f: Fighter, aim: Vec) {
    try {
      const plan = invisibilitySuperPlan(this.data, f.brawler);
      if (!plan) { this.unresolvedSkills.add(f.brawler.super.Name); return false; }
      if (!this.validateAttackEffect(f, true, aim)) return false;
      this.skillInvisibility.set(f.id, { ...plan, remaining: plan.active });
      f.superCharge = 0; f.shield = 0;
      f.lastCombat = this.time;
      f.cooldown = plan.cooldown;
      this.emit('super', f, 0, f.team);
      this.attackVisual(f, true, 'UseEffect');
      return true;
    } catch (error) {
      this.unresolvedEffects.add(`invisibility:${f.brawler.id}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private shieldSkill(f: Fighter, aim: Vec) {
    try {
      const plan = shieldSuperPlan(this.data, f.brawler);
      if (!plan) { this.unresolvedSkills.add(f.brawler.super.Name); return false; }
      if (!this.validateAttackEffect(f, true, aim)) return false;
      this.skillShields.set(f.id, { skill: plan.skill, remaining: plan.active, percent: plan.percent });
      f.superCharge = 0; f.shield = 0;
      f.lastCombat = this.time;
      f.cooldown = plan.cooldown;
      this.emit('super', f, 0, f.team);
      this.attackVisual(f, true, 'UseEffect');
      return true;
    } catch (error) {
      this.unresolvedEffects.add(`shield:${f.brawler.id}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  private attackVisual(f: Fighter, ultimate: boolean, trigger: 'UseEffect' | 'AttackEffect', type: 'effect' | 'shot' = 'effect', angle = f.angle) {
    this.emit(type, f, 0, f.team, {kind:'attack',name:f.brawler.id,role:ultimate?'super':'weapon',trigger,angle,entityId:f.id});
  }

  private utilitySkill(f: Fighter, aim: Vec, ultimate: boolean) {
    const skill=ultimate?f.brawler.super:f.brawler.weapon;
    try {
      const plan = ultimate ? statusSuperPlan(this.data, f.brawler) : boltWeaponPlan(this.data, f.brawler);
      if (!plan) { this.unresolvedSkills.add(skill.Name); return false; }
      if (!this.validateAttackEffect(f, ultimate, aim)) return false;
      const key=`${f.id}:${plan.skill.Name}`;
      if (this.utilitySkills.has(key)) return false;
      if (![aim.x,aim.y].every(Number.isFinite)) throw new Error('Invalid utility aim');
      if (plan.area && this.areas.length >= COMBAT_POLICY.maximumAreas) { this.unresolvedEffects.add(`skill:${plan.skill.Name}:area capacity`); return false; }
      this.breakInvisibilityOnAttack(f);
      f.shield = 0;f.lastCombat = f.attackTime = this.time;f.angle = direction(f, aim);
      f.cooldown = plan.cooldown;
      if (ultimate) f.superCharge = 0;else f.ammo -= 1;
      this.utilitySkills.set(key,{owner:f.id,remaining:plan.active});
      for (const status of plan.statuses) this.applyStatus(f, status.Name, f.id, ultimate);
      if (plan.area) {
        const area = this.spawnArea(plan.area.Name, { owner:f.id,team:f.team,damage:sourceNumber(plan.skill,'Damage') * fighterStatMultiplier(f),super:true,chainDepth:0,vx:Math.cos(f.angle),vy:Math.sin(f.angle) }, f);
        if (area && plan.skill.AreaEffectFollowType === 'follow') area.followOwner = f.id;
      }
      this.emit(ultimate?'super':'shot', f, 0, f.team, plan.skill.UseEffect ? { kind:'skill',name:plan.skill.Name,trigger:'UseEffect',angle:f.angle,entityId:f.id } : undefined);
      return true;
    } catch (error) { this.unresolvedEffects.add(`skill:${skill.Name}:snapshot rejected: ${error instanceof Error ? error.message : String(error)}`);return false; }
  }

  private clampAim(f: Vec, aim: Vec, skill: Row): Vec {
    const length = Math.min(distance(f, aim), number(skill.CastingRange, 23) / 3);
    const angle = direction(f, aim);
    return { x: clamp(f.x + Math.cos(angle) * length, 0.5, this.grid.width - 0.5), y: clamp(f.y + Math.sin(angle) * length, 0.5, this.grid.height - 0.5) };
  }

  private burstStep(f: Fighter, dt: number) {
    if (!f.burst || f.hp <= 0) return;
    f.burst.timer -= dt;
    if (f.burst.timer > 0) return;
    const burst = f.burst;
    if (!this.validateAttackEffect(f, burst.super, burst.aim)) { f.burst = null; return; }
    const skill = burst.super ? f.brawler.super : f.brawler.weapon;
    const projectile = burst.super ? f.brawler.superProjectile : f.brawler.projectile;
    if (!skill.Projectiles) {
      this.meleeStrike(f, burst.aim, skill, burst.super);
      this.attackVisual(f, burst.super, 'AttackEffect', 'shot', burst.angle);
      burst.remaining--;
      burst.timer += number(skill.MsBetweenAttacks, 100) / 1000;
      if (burst.remaining <= 0) f.burst = null;
      return;
    }
    const summonSource = this.data.pets.find(pet => pet.character.Name === skill.SummonedCharacters);
    const summonKind = summonSource?.id;
    const summon: Bullet['summon'] = (summonKind === 'bear' || summonKind === 'turret' || summonKind === 'cannon') && number(skill.NumSpawns) === 1 && number(skill.MaxSpawns) === 1
      ? { kind: summonKind, angle: f.angle } : undefined;
    const count = Math.max(1, number(skill.NumBulletsInOneAttack, 1));
    const volleyHits = sourceFlag(projectile.DamageOnlyWithOneProj) ? new Set<number>() : undefined;
    const spread = number(skill.Spread) * Math.PI / 360;
    for (let i = 0; i < count && this.bullets.length < RULES.maxBullets; i++) {
      const offset = count > 1 ? (i / (count - 1) - 0.5) * spread : (this.random() - 0.5) * spread;
      const angle = burst.angle + offset;
      const indirect = sourceFlag(projectile.Indirect);
      const aim = this.clampAim(f, burst.aim, skill);
      if (indirect && !summon && (count > 1 || burst.super)) { aim.x += Math.sin(i * 2.4 + burst.remaining) * 0.7; aim.y += Math.cos(i * 2.4 + burst.remaining) * 0.7; }
      const range = indirect ? distance(f, aim) : number(skill.CastingRange, 23) / 3;
      const bulletAngle = indirect ? direction(f, aim) : angle;
      this.emitProjectile(projectile, f, aim, bulletAngle, range, number(skill.Damage) * fighterStatMultiplier(f), burst.super, 0, COMBAT_POLICY.projectileOrigin, f, undefined, volleyHits, summon);
    }
    this.attackVisual(f, burst.super, 'AttackEffect', 'shot', burst.angle);
    burst.remaining--;
    burst.timer += number(skill.MsBetweenAttacks, 100) / 1000;
    if (burst.remaining <= 0) f.burst = null;
  }

  private meleeStrike(f: Fighter, aim: Vec, skill: Row, ultimate: boolean) {
    const area = this.data.areas.find(a => a.Name === skill.AreaEffectObject);
    const range = area?.Radius ? number(area.Radius) / RULES.unitsPerTile : number(skill.CastingRange) / 3;
    const damage = (number(skill.Damage) || number(area?.Damage)) * fighterStatMultiplier(f);
    const angle = direction(f, aim);
    const spread = skill.Spread ? number(skill.Spread) * Math.PI / 360 : Math.PI * 2;
    if (area) this.emit('effect', f, 0, f.team, { kind: 'area', name: area.Name, trigger: 'Effect', angle, ownerId: f.id });
    for (const target of [...this.fighters, ...this.trainingTargets]) {
      if (target.hp <= 0 || distance(f, target) > range) continue;
      const delta = Math.atan2(Math.sin(direction(f, target) - angle), Math.cos(direction(f, target) - angle));
      if (!area && Math.abs(delta) > spread / 2) continue;
      if (area?.RequireLineOfSight === 'true' && !this.grid.lineClear(f, target)) continue;
      if (target.team !== f.team) {
        if (damage > 0) this.damage(target, damage, f.id, ultimate);
        if ('brawler' in target && area?.PushbackStrength) {
          const amount = number(area.PushbackStrength) / RULES.unitsPerTile;
          const toward = direction(f, target);
          this.move(target, Math.cos(toward) * amount, Math.sin(toward) * amount);
        }
      } else if (area?.Type === 'HealAndDamage') {
        const healed = Math.min(target.maxHp - target.hp, damage * number(area.CustomValue) / 100);
        target.hp += healed;
        if (healed > 0) this.emit('heal', target, healed, f.team);
      }
    }
    for (const crate of this.crates) if (crate.hp > 0 && distance(f, crate) <= range && damage > 0) this.damageCrate(crate, damage);
  }

  private emitProjectile(source: Row, owner: Pick<Fighter, 'id' | 'team' | 'brawler'>, aim: Vec, angle: number, range: number, damage: number, ultimate: boolean, chainDepth: number, offset = 0, origin: Vec = this.fighters.find(f => f.id === owner.id)!, originHeight?: number, sharedHits?: Set<number>, summon?: Bullet['summon']) {
    const indirect = sourceFlag(source.Indirect);
    let speed = sourceNumber(source, 'Speed') / RULES.unitsPerTile;
    if (!source.Name || speed <= 0 || range < 0 || range === 0 && !indirect) { this.unresolvedEffects.add(`projectile:${source.Name || 'missing'}:speed-or-range`); return false; }
    if (this.bullets.length >= RULES.maxBullets || chainDepth > COMBAT_POLICY.maximumChainDepth) { this.unresolvedEffects.add(`projectile:${source.Name}:capacity`); return false; }
    if (indirect) offset = Math.min(offset, range);
    const flightDuration = indirect ? projectileFlightSeconds(source, range - offset) : 0;
    if (indirect) speed = (range - offset) / flightDuration;
    const bullet: Bullet = { id: this.nextId++, owner: owner.id, team: owner.team, x: origin.x + Math.cos(angle) * offset, y: origin.y + Math.sin(angle) * offset, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, remaining: Math.max(COMBAT_POLICY.epsilon, range - offset), maxDistance: Math.max(COMBAT_POLICY.epsilon, range), radius: Math.max(0, sourceNumber(source, 'Radius') / RULES.unitsPerTile), damage, super: ultimate, kind: indirect ? `lob:${owner.brawler.id}` : owner.brawler.id, hit: sharedHits ?? new Set(), bounces: 0, piercing: sourceFlag(source.PiercesCharacters), breakWalls: sourceFlag(source.PiercesEnvironment) || sourceFlag(source.PiercesEnvironmentLikeButter), aim: { x: aim.x, y: aim.y }, source, origin: { x: origin.x, y: origin.y }, traveled: offset, age: 0, landed: false, chainDepth, flightDuration, specialTrailState: PROJECTILE_TRAIL_SOURCE.state.normal };
    this.bullets.push(bullet);
    if (summon) bullet.summon = { ...summon };
    if (originHeight !== undefined) bullet.originHeight = originHeight;
    if (source.OnCreateAreaEffect) this.spawnArea(source.OnCreateAreaEffect, bullet, origin);
    if (source.SpawnItem) this.unresolvedEffects.add(`projectile:${source.Name}:SpawnItem:${source.SpawnItem}`);
    return true;
  }

  private stepBullets(dt: number) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.age += dt;
      const indirect = sourceFlag(b.source.Indirect);
      if (b.landed) {
        if (b.age + COMBAT_POLICY.epsilon >= sourceSeconds(sourceNumber(b.source, 'TriggerWithDelayMs'))) { this.projectileVisual(b, b.aim, 'MaxRangeReachedEffect'); this.projectileImpact(b, b.aim); this.bullets.splice(i, 1); }
        continue;
      }
      const speed = Math.hypot(b.vx, b.vy);
      const travel = Math.min(b.remaining, speed * dt);
      const start = { x: b.x, y: b.y };
      const next = { x: b.x + b.vx / (speed || 1) * travel, y: b.y + b.vy / (speed || 1) * travel };
      let expired = false;
      let impact = false;
      let wallImpact: Vec | null = null;
      let characterStopped = false;
      if (!indirect) {
        const steps = Math.max(1, Math.ceil(travel / COMBAT_POLICY.collisionStep));
        for (let k = 1; k <= steps; k++) {
          const p = { x: start.x + (next.x - start.x) * k / steps, y: start.y + (next.y - start.y) * k / steps };
          if (!this.grid.blocked(p.x, p.y, true)) continue;
          if (sourceFlag(b.source.PassesEnvironment) && p.x >= 0 && p.y >= 0 && p.x < this.grid.width && p.y < this.grid.height) continue;
          if (b.breakWalls && this.grid.destroy(p.x, p.y)) { this.emit('wall', p); this.projectileVisual(b, p, 'HitEffectEnv'); continue; }
          wallImpact = p;
          if (sourceFlag(b.source.IsBouncing)) {
            if (this.grid.blocked(p.x, start.y, true)) b.vx *= -1;
            else b.vy *= -1;
            if (b.bounces < sourceNumber(b.source, 'MaxDistanceBounces')) b.remaining += sourceNumber(b.source, 'DistanceAddFromBounce') / RULES.unitsPerTile;
            b.bounces++;
            next.x = start.x;
            next.y = start.y;
          } else { expired = true; impact = true; next.x = p.x; next.y = p.y; }
          break;
        }
        if (!expired || impact) {
          const wallExpired = expired;
          expired = false;
          const healingPercent = sourceNumber(b.source, 'HealOwnPercent');
          const healing = healingPercent > 0;
          const attributes = healing ? b.source.BooleanAttributes?.split(';') : undefined;
          const damages = !healing || !!attributes?.includes('HealAndDamage');
          const targets: (Fighter | TrainingTarget | Pet | Crate)[] = [
            ...this.fighters.filter(target => {
              if (target.hp <= 0 || target.dash?.jump) return false;
              if (healing) return target.team === b.team
                ? target.id !== b.owner || !attributes?.includes('NoHealSelf')
                : damages && target.id !== b.owner;
              return target.id !== b.owner && (target.team !== b.team || !!b.source.StatusEffectAlly);
            }),
            ...this.trainingTargets.filter(target => target.hp > 0 && target.team !== b.team && !healing),
            ...this.pets.filter(target => damages && target.team !== b.team && target.hp > 0),
            ...this.crates.filter(target => damages && target.hp > 0)
          ];
          const hits = targets.filter(target => !b.hit.has(target.id)).map(target => {
            const radius = 'brawler' in target ? number(target.brawler.character.CollisionRadius, COMBAT_POLICY.defaultCollisionRadius) / RULES.unitsPerTile : 'characterId' in target ? number(target.character.CollisionRadius, COMBAT_POLICY.defaultCollisionRadius) / RULES.unitsPerTile : 'kind' in target ? COMBAT_POLICY.petRadius : COMBAT_POLICY.crateRadius;
            return { target, contact: segmentCircleContact(target, b.radius + radius, start, next) };
          }).filter((hit): hit is { target: Fighter | TrainingTarget | Pet | Crate; contact: number } => hit.contact !== null).sort((a, b) => a.contact - b.contact);
          const segmentLength = distance(start, next);
          for (const { target, contact } of hits) {
            const damage = b.damage * projectileDamageMultiplier(b.source, b.traveled + contact * segmentLength, b.maxDistance);
            if (b.hit.has(target.id)) continue;
            b.hit.add(target.id);
            const point = { x: start.x + (next.x - start.x) * contact, y: start.y + (next.y - start.y) * contact };
            this.projectileVisual(b, point, 'team' in target ? 'HitEffectChar' : 'HitEffectEnv');
            if ('brawler' in target) {
              if (healing && target.team === b.team) {
                const healed = Math.max(0, Math.min(target.maxHp - target.hp, Math.trunc(damage * healingPercent / 100)));
                target.hp += healed;
                if (healed > 0) this.emit('heal', target, healed, target.team);
                if (b.source.StatusEffectAlly) this.applyStatus(target, b.source.StatusEffectAlly, b.owner, b.super);
              } else if (target.team !== b.team) {
                this.damage(target, damage, b.owner, b.super);
                if (b.source.StatusEffectEnemy) this.applyStatus(target, b.source.StatusEffectEnemy, b.owner, b.super);
              } else if (b.source.StatusEffectAlly) this.applyStatus(target, b.source.StatusEffectAlly, b.owner, b.super);
            } else if ('characterId' in target) {
              if (target.team !== b.team) this.damage(target, damage, b.owner, b.super);
            } else if ('kind' in target) this.damagePet(target, damage);
            else this.damageCrate(target, damage);
            if (!b.piercing || !('team' in target)) {
              next.x = start.x + (next.x - start.x) * contact;
              next.y = start.y + (next.y - start.y) * contact;
              expired = true; impact = true; characterStopped = true; break;
            }
          }
          expired ||= wallExpired;
        }
        if (wallImpact && !characterStopped) this.projectileVisual(b, wallImpact, 'HitEffectEnv');
      }
      b.x = next.x;
      b.y = next.y;
      b.remaining -= travel;
      b.traveled += travel;
      if ((indirect ? b.age + COMBAT_POLICY.epsilon >= b.flightDuration : b.remaining <= COMBAT_POLICY.epsilon) || expired) {
        if (indirect && b.age + COMBAT_POLICY.epsilon < sourceSeconds(sourceNumber(b.source, 'TriggerWithDelayMs'))) {
          b.landed = true; b.x = b.aim.x; b.y = b.aim.y; b.remaining = 0; continue;
        }
        if (!expired) this.projectileVisual(b, indirect ? b.aim : b, 'MaxRangeReachedEffect');
        if (indirect || impact || b.remaining <= 0.001) this.projectileImpact(b, indirect ? b.aim : b);
        this.bullets.splice(i, 1);
      }
    }
  }

  private projectileVisual(b: Bullet, p: Vec, trigger: VisualTrigger['trigger']) {
    this.emit('effect', p, 0, b.team, { kind: 'projectile', name: b.source.Name, trigger, angle: Math.atan2(b.vy, b.vx), ownerId: b.owner });
  }

  private projectileImpact(b: Bullet, p: Vec) {
    if (b.summon) {
      const { kind, angle } = b.summon;
      const schema = this.data.pets.find(row => row.id === kind)?.character;
      if (!schema) throw new Error(`Missing summon schema: ${kind}`);
      const point = this.grid.nearestOpen(p);
      for (const pet of this.pets) if (pet.owner === b.owner && pet.kind === kind && pet.hp > 0) {
        pet.hp = 0; this.summonVisual(pet, 'DeathEffect');
      }
      const owner = this.fighters.find(fighter => fighter.id === b.owner);
      const maxHp = Math.round(number(schema.Hitpoints) * (owner ? trainingPowerMultiplier(owner.powerLevel) : 1));
      const pet: Pet = { ...point, id: this.nextId++, owner: b.owner, team: b.team, kind,
        hp: maxHp, maxHp, cooldown: 0.5,
        path: [], nextThink: 0, angle, moving: false, attackSequence: 0 };
      this.pets.push(pet); this.summonVisual(pet, 'SpawnEffect');
    }
    for (const [index, name] of projectileAreaNames(b.source).entries()) {
      const percent = index === 1 ? sourceNumber(b.source, 'AreaEffect2DamagePercent') : 0;
      this.spawnArea(name, { ...b, damage: b.damage * (percent > 0 ? percent / COMBAT_UNITS.percent : 1) }, p, index === 0 ? b.hit : undefined);
    }
  }

  private spawnArea(name: string, context: Pick<Bullet, 'owner' | 'team' | 'damage' | 'super' | 'chainDepth' | 'vx' | 'vy'>, p: Vec, skip = new Set<number>()) {
    const source = this.data.areas.find(area => area.Name === name);
    if (!source) { this.unresolvedEffects.add(`area:${name}:missing`); return; }
    if (!SUPPORTED_AREA_TYPES.has(source.Type)) { this.unresolvedEffects.add(`area:${name}:type:${source.Type}`); return; }
    if (this.areas.length >= COMBAT_POLICY.maximumAreas || context.chainDepth >= COMBAT_POLICY.maximumChainDepth) { this.unresolvedEffects.add(`area:${name}:capacity-or-cycle`); return; }
    const [startRadius, endRadius] = areaRadii(source), duration = areaDurationSeconds(source);
    const owner = this.fighters.find(f => f.id === context.owner);
    const area: Area = { ...p, id: this.nextId++, owner: context.owner, team: context.team, radius: startRadius, duration, initialDuration: duration, startRadius, endRadius, source, tick: 0, damage: projectileAreaDamage(source, context.damage, owner ? fighterStatMultiplier(owner) : 1), slow: false, ultimate: context.super, angle: Math.atan2(context.vy, context.vx), chainDepth: context.chainDepth + 1, statusTick: 0, skipInitial: new Set(skip), affected: new Set(), updatedAt: this.time };
    this.areas.push(area);
    this.emit('effect', p, 0, area.team, { kind: 'area', name: source.Name, trigger: 'Effect', angle: area.angle, entityId: area.id, ownerId: area.owner });
    if (sourceFlag(source.DestroysEnvironment)) for (let y = Math.floor(p.y - area.radius); y <= p.y + area.radius; y++) for (let x = Math.floor(p.x - area.radius); x <= p.x + area.radius; x++) {
      if (distance({ x: x + 0.5, y: y + 0.5 }, p) <= area.radius && this.grid.destroy(x, y)) this.emit('wall', { x, y });
    }
    if (source.Type === 'BulletExplosion') this.areaProjectiles(area);
    if (['Damage', 'HealAndDamage'].includes(source.Type) || ['Dot', 'Hot', 'HotAndDot'].includes(source.Type) && !sourceFlag(source.DelayFirstTick)) this.applyArea(area);
    if (['Dot', 'Hot', 'HotAndDot'].includes(source.Type)) area.tick = COMBAT_POLICY.dotInterval;
    if (source.StatusEffectEnemy || source.StatusEffectAlly || source.StatusEffectSelf) this.applyAreaStatuses(area);
    return area;
  }

  private areaProjectiles(area: Area) {
    if (area.source.BulletExplosionItem) this.unresolvedEffects.add(`area:${area.source.Name}:BulletExplosionItem:${area.source.BulletExplosionItem}`);
    if (!area.source.BulletExplosionBullet && area.source.BulletExplosionItem) return;
    const source = this.data.schemas?.projectiles[area.source.BulletExplosionBullet];
    const owner = this.fighters.find(f => f.id === area.owner);
    if (!source || !owner) { this.unresolvedEffects.add(`area:${area.source.Name}:BulletExplosionBullet:${area.source.BulletExplosionBullet || 'missing'}`); return; }
    const count = sourceNumber(area.source, 'CustomValue'), range = sourceNumber(area.source, 'BulletExplosionBulletDistance') * RULES.rangeUnits / RULES.unitsPerTile;
    if (!Number.isSafeInteger(count) || count <= 0 || count > RULES.maxBullets) { this.unresolvedEffects.add(`area:${area.source.Name}:projectile-count`); return; }
    const initial = sourceNumber(area.source, 'BulletAngleOffset') * Math.PI / 180;
    for (let i = 0; i < count; i++) {
      const angle = initial + i * Math.PI * 2 / count;
      const aim = { x: area.x + Math.cos(angle) * range, y: area.y + Math.sin(angle) * range };
      this.emitProjectile(source, owner, aim, angle, range, area.damage, area.ultimate, area.chainDepth, sourceNumber(area.source, 'BulletExplosionBulletOffset') / RULES.unitsPerTile, area);
    }
  }

  private damageCrate(crate: Crate, damage: number) {
    crate.hp -= damage;
    this.emit('damage', crate, damage, -1);
    if (crate.hp <= 0) this.pickups.push({ id: this.nextId++, x: crate.x, y: crate.y, kind: 'power', amount: 1, age: 0 });
  }

  damage(target: Fighter | TrainingTarget, amount: number, ownerId: number, ultimate = false, chargeScale = 1) {
    const trainingTarget = 'characterId' in target;
    if (target.hp <= 0 || 'shield' in target && target.shield > 0 || !Number.isFinite(amount) || amount <= 0) return;
    const owner = this.fighters.find(f => f.id === ownerId);
    let damage:number,chargeUnits=0;
    try {
      if(!Number.isFinite(chargeScale)||chargeScale<0)throw new Error('Invalid damage charge scale');
      const outgoing=owner?.brawler.id==='bolt'&&!ultimate ? boltWeaponModifier(Math.round(amount),owner.statuses,'DamageBoostPercent') : Math.round(amount);
      damage = statusShieldDamage(outgoing, trainingTarget ? [] : target.statuses, trainingTarget ? 0 : this.skillShields.get(target.id)?.percent ?? 0);
      if (damage <= 0) return;
      if(owner){
        const chargeInput = modifierSuperChargeInput(damage, this.eventModifiers.fastSuperCharge);
        chargeUnits=normalSuperChargeUnits(chargeInput, sourceNumber(owner.brawler.character, ultimate ? 'UltiChargeUltiMul' : 'UltiChargeMul'));
        if(owner.brawler.id==='bolt'&&!ultimate)chargeUnits=boltWeaponModifier(chargeUnits,owner.statuses,'UltiChargeBoostPercent');
      }
    }catch(error){this.unresolvedEffects.add(`damage:${ownerId}->${target.id}:snapshot rejected: ${error instanceof Error?error.message:String(error)}`);return;}
    const actualDamage = Math.min(target.hp, damage);
    if (owner && owner.team !== target.team) {
      owner.damageDealt += actualDamage;
      if (trainingTarget && owner.id === this.player.id) this.training?.record(this.time, actualDamage);
    }
    target.hp -= damage;
    target.lastCombat = this.time;
    this.emit('damage', target, damage, target.team);
    if (owner) {
      owner.superCharge = clamp(owner.superCharge + chargeUnits / MOVEMENT_CHARGE.chargeCapacity * chargeScale, 0, 1);
    }
    if (trainingTarget) {
      if (target.hp <= 0) {
        target.hp = 0;
        target.respawn = this.respawnSeconds;
        this.emit('death', target, 0, target.team);
      }
      return;
    }
    if (target.hp <= 0) {
      target.deaths++;
      target.hp = 0;
      target.respawn = this.respawnSeconds;
      this.ball?.drop(target);
      target.burst = null;
      target.dash = null;
      target.statuses = [];
      this.skillShields.delete(target.id);
      this.skillInvisibility.delete(target.id);
      for (let i = 0; i < target.gems; i++) {
        const angle = this.random() * Math.PI * 2;
        const p = this.grid.nearestOpen({ x: target.x + Math.cos(angle) * this.random() * 1.5, y: target.y + Math.sin(angle) * this.random() * 1.5 });
        this.pickups.push({ ...p, id: this.nextId++, kind: 'gem', amount: 1, age: 0 });
      }
      target.gems = 0;
      if (this.mode === 'Showdown') {
        this.pickups.push({ x: target.x, y: target.y, id: this.nextId++, kind: 'power', amount: Math.max(1, Math.floor(target.power / 2)), age: 0 });
        if (target.id === 0) this.playerRank = this.alive.length + 1;
      }
      if (owner) {
        owner.kills++;
        const score = this.mode === 'Bounty' ? Math.min(7, 2 + target.kills) : 0;
        if (this.mode === 'Bounty') this.score[owner.team] += score;
        this.kills.unshift({ id: this.nextId++, killer: owner.name, victim: target.name, killerId: owner.id, victimId: target.id, killerBrawler: owner.brawler.id, victimBrawler: target.brawler.id, team: owner.team, victimTeam: target.team, time: this.time, score });
        this.kills.splice(RULES.maxEvents);
      }
      this.emit('death', target, 0, target.team);
    }
  }

  private respawn(f: Fighter, roundReset = false) {
    const code = this.ball && !roundReset ? f.team === 0 ? '6' : '7' : f.team === 0 ? '1' : '2';
    const spawns = this.grid.spawns.get(code) ?? [];
    const p = this.trainingLayout && f.id === this.player.id ? this.trainingLayout.playerSpawn : spawns[f.id % Math.max(1, spawns.length)] ?? this.grid.nearestOpen({ x: this.grid.width / 2, y: f.team === 0 ? this.grid.height - 2 : 2 });
    Object.assign(f, p, { hp: f.maxHp, ammo: number(f.brawler.weapon.MaxCharge, 3), shield: RULES.spawnShieldSeconds, lastCombat: this.time, cooldown: 0.2, statuses: [], path: [], nextThink: 0, moving: false, respawn: 0, burst: null, dash: null });
    this.movementCharges.delete(f.id);
    this.skillShields.delete(f.id);
    this.skillInvisibility.delete(f.id);
    for (const [key,state] of this.utilitySkills) if(state.owner===f.id)this.utilitySkills.delete(key);
    this.chargeMovement(f, 0);
  }

  private stepTrainingTargets(dt: number) {
    if (!this.training) return;
    for (const target of this.trainingTargets) {
      if (target.hp > 0) continue;
      target.respawn = Math.max(0, target.respawn - dt);
      if (target.respawn > 0) continue;
      target.hp = target.maxHp;
      target.lastCombat = this.time;
      target.respawn = 0;
      this.emit('effect', target, 0, target.team);
    }
  }

  private resetBallRound() {
    this.ball!.reset();
    this.bullets.length = this.areas.length = this.pets.length = this.pickups.length = 0;
    this.areaImmunity.clear();
    for (const f of this.fighters) {
      this.respawn(f, true);
      f.angle = f.team === 0 ? -Math.PI / 2 : Math.PI / 2;
    }
  }

  private ballBotStep(f: Fighter, dt: number) {
    const ball = this.ball!, goal = ball.attackGoal(f.team), holder = this.fighters.find(o => ball.heldBy(o));
    const enemy = nearestPoint(f, this.fighters, o => o.team !== f.team && this.visible(f, o));
    const range = number(f.brawler.weapon.CastingRange) / 3;
    if (this.time >= f.nextThink) {
      f.nextThink = this.time + RULES.botThinkSeconds + this.random() * RULES.difficulties[this.difficulty].reaction;
      let target: Vec = ball;
      if (holder?.id === f.id) {
        target = { x: goal.x, y: goal.y + (f.team === 0 ? 1 : -1) * Math.max(1, ball.range - 1) };
        if (distance(f, goal) < ball.range && !this.grid.lineClear(f, goal)) target = goal;
      } else if (holder?.team === f.team) {
        target = { x: clamp(holder.x + (f.id % 2 ? -1 : 1) * BALL_POLICY.botSupportOffset, 1, this.grid.width - 1), y: clamp(holder.y + (f.team === 0 ? -1 : 1) * BALL_POLICY.botSupportOffset, 1, this.grid.height - 1) };
      } else if (!holder) {
        const nearest = nearestPoint(ball, this.fighters, o => o.team === f.team && o.hp > 0);
        if (nearest?.id !== f.id) target = { x: clamp(ball.x + (f.id % 2 ? -1 : 1) * BALL_POLICY.botSupportOffset, 1, this.grid.width - 1), y: clamp(ball.y + (f.team === 0 ? 1 : -1) * BALL_POLICY.botSupportOffset, 1, this.grid.height - 1) };
      }
      f.target = target; f.path = this.grid.path(f, target);
    }
    const next = f.path[0];
    f.moving = false;
    if (next) {
      const d = distance(f, next);
      if (d < 0.15) f.path.shift();
      else this.move(f, (next.x - f.x) / d * this.speed(f) * dt, (next.y - f.y) / d * this.speed(f) * dt);
      f.angle = direction(f, next);
    }
    if (ball.heldBy(f)) {
      const ultimate = f.superCharge >= 1 && distance(f, goal) > ball.range - BALL_POLICY.botShootMargin;
      if (distance(f, goal) < (ultimate ? ball.superRange : ball.range) - BALL_POLICY.botShootMargin && this.grid.lineClear(f, goal)) {
        f.angle = direction(f, goal); this.attack(f, goal, ultimate);
      } else if (enemy && distance(f, enemy) < BALL_POLICY.botPressureRange) {
        const receiver = this.fighters.filter(ally => ally.id !== f.id && ally.team === f.team && ball.canCarry(ally) && distance(f, ally) < ball.range - BALL_POLICY.botShootMargin && distance(ally, goal) + BALL_POLICY.botPassAdvance < distance(f, goal) && this.grid.lineClear(f, ally)).sort((a, b) => distance(a, goal) - distance(b, goal))[0];
        if (receiver) { f.angle = direction(f, receiver); this.attack(f, receiver, false); }
      }
      return;
    }
    if (enemy && distance(f, enemy) < range && (sourceFlag(f.brawler.projectile.Indirect) || this.grid.lineClear(f, enemy))) {
      const accuracy = RULES.difficulties[this.difficulty].accuracy;
      const aim = { x: enemy.x + (this.random() - 0.5) * accuracy * 6, y: enemy.y + (this.random() - 0.5) * accuracy * 6 };
      f.angle = direction(f, aim);
      this.attack(f, aim, f.superCharge >= 1 && distance(f, enemy) < number(f.brawler.super.CastingRange, 21) / 3);
    }
  }

  private moveDash(f: Fighter, dt: number) {
    const dash = f.dash!;
    const travel = Math.min(dash.remaining, dash.speed * dt);
    const next = { x: clamp(f.x + Math.cos(f.angle) * travel, 0.5, this.grid.width - 0.5), y: clamp(f.y + Math.sin(f.angle) * travel, 0.5, this.grid.height - 0.5) };
    if (!dash.jump) {
      if (dash.destroysWalls) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.grid.destroy(next.x + dx * 0.5, next.y + dy * 0.5);
      if (!this.grid.fits(next.x, next.y)) dash.remaining = 0;
      else { f.x = next.x; f.y = next.y; }
      for (const enemy of this.fighters) if (enemy.hp > 0 && enemy.team !== f.team && !dash.hit.has(enemy.id) && distance(f, enemy) < 1) {
        this.damage(enemy, dash.damage, f.id, dash.ultimate ?? true);
        dash.hit.add(enemy.id);
      }
    } else { f.x = next.x; f.y = next.y; }
    dash.remaining -= travel;
    if (dash.remaining <= 0) {
      if (!this.grid.fits(f.x, f.y)) {
        const p = this.grid.nearestOpen(f);
        f.x = p.x; f.y = p.y;
      }
      if (dash.jump) {
        for (const enemy of this.fighters) if (enemy.hp > 0 && enemy.team !== f.team && distance(f, enemy) < (dash.impactRadius ?? 2.2)) this.damage(enemy, dash.damage, f.id, dash.ultimate ?? true);
        if (dash.destroysWalls) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy < 5) this.grid.destroy(f.x + dx, f.y + dy);
        if (dash.ultimate) this.emit('super', f, 0, f.team);
      }
      f.dash = null;
    }
  }

  private summonVisual(pet: Pet, trigger: 'SpawnEffect' | 'AutoAttackStartEffect' | 'TakeDamageEffect' | 'DeathEffect') {
    const schema = this.data.pets.find(row => row.id === pet.kind)?.character;
    if (!schema) { this.unresolvedEffects.add(`summon:${pet.kind}:source-missing`); return; }
    if (!schema[trigger]) return;
    const point = trigger === 'AutoAttackStartEffect' ? summonAttackPoint(pet, pet.angle, schema) : { ...pet, angle: 0 };
    this.emit('effect', point, 0, pet.team, { kind: 'summon', name: pet.kind, trigger, angle: point.angle, entityId: pet.id, ownerId: pet.owner });
  }
  private damagePet(pet: Pet, damage: number) {
    if (pet.hp <= 0) return;
    if (!Number.isFinite(damage) || damage < 0) { this.unresolvedEffects.add(`summon:${pet.kind}:invalid-damage`); return; }
    if (damage === 0) return;
    pet.hp = Math.max(0, pet.hp - damage);
    this.summonVisual(pet, 'TakeDamageEffect');
    if (pet.hp === 0) this.summonVisual(pet, 'DeathEffect');
  }
  private stepPets(dt: number) {
    for (const pet of this.pets) {
      pet.moving = false;
      if (pet.hp <= 0) continue;
      const schema = this.data.pets.find(p => p.id === pet.kind)!.character;
      pet.cooldown -= dt;
      const target = [...this.fighters.filter(f => f.hp > 0 && f.team !== pet.team), ...this.trainingTargets.filter(f => f.hp > 0 && f.team !== pet.team)].sort((a, b) => distance(pet, a) - distance(pet, b))[0];
      if (!target) continue;
      const range = number(schema.AutoAttackRange, 6) / 3;
      const projectile = schema.AutoAttackProjectile && this.data.schemas?.projectiles[schema.AutoAttackProjectile];
      const indirect = !!projectile && sourceFlag(projectile.Indirect);
      if (distance(pet, target) < range && (indirect || this.grid.lineClear(pet, target))) {
        pet.angle = Math.atan2(target.y - pet.y, target.x - pet.x);
        if (pet.cooldown <= 0) {
          const owner = this.fighters.find(f => f.id === pet.owner);
          if (!owner) { this.unresolvedEffects.add(`summon:${pet.kind}:owner-missing`); continue; }
          if (schema.AutoAttackProjectile) {
            if (!projectile) { this.unresolvedEffects.add(`summon:${pet.kind}:projectile-or-owner-missing`); continue; }
            const spread = number(schema.AutoAttackProjectileSpread) * Math.PI / 360;
            const angle = pet.angle + (this.random() - .5) * spread;
            if (!this.emitProjectile(projectile, owner, target, angle, indirect ? distance(pet, target) : range, number(schema.AutoAttackDamage) * fighterStatMultiplier(owner), false, 0, 0, pet, number(schema.ProjectileStartZ) / RULES.unitsPerTile)) continue;
          } else this.damage(target, number(schema.AutoAttackDamage) * fighterStatMultiplier(owner), pet.owner);
          pet.cooldown = number(schema.AutoAttackSpeedMs, 600) / 1000;
          pet.attackSequence++;
          this.summonVisual(pet, 'AutoAttackStartEffect');
        }
      } else if (pet.kind === 'bear') {
        if (this.time >= pet.nextThink) { pet.path = this.grid.path(pet, target); pet.nextThink = this.time + 0.5; }
        const next = pet.path[0];
        if (next) {
          const d = distance(pet, next);
          if (d < 0.15) pet.path.shift();
          else {
            const x = pet.x, y = pet.y;
            this.move(pet, (next.x - pet.x) / d * number(schema.Speed) / RULES.unitsPerTile * dt, (next.y - pet.y) / d * number(schema.Speed) / RULES.unitsPerTile * dt);
            pet.moving = pet.x !== x || pet.y !== y;
            if (pet.moving) pet.angle = Math.atan2(pet.y - y, pet.x - x);
          }
        }
      }
    }
  }

  private stepAreas() {
    for (let i = this.areas.length - 1; i >= 0; i--) {
      const a = this.areas[i];
      if (a.followOwner !== undefined) {
        const owner = this.fighters.find(f => f.id === a.followOwner);
        if (!owner || owner.hp <= 0) a.duration = 0;
        else { a.x = owner.x; a.y = owner.y; }
      }
      const elapsed = this.time - a.updatedAt;
      a.updatedAt = this.time;
      const activeTime = Math.min(elapsed, Math.max(0, a.duration));
      a.duration -= elapsed;
      const fraction = a.initialDuration > 0 ? clamp(1 - a.duration / a.initialDuration, 0, 1) : 1;
      a.radius = a.startRadius + (a.endRadius - a.startRadius) * fraction;
      if (['Dot', 'Hot', 'HotAndDot'].includes(a.source.Type)) {
        a.tick -= activeTime;
        while (a.tick <= COMBAT_POLICY.epsilon && a.duration >= -COMBAT_POLICY.epsilon) { this.applyArea(a); a.tick += COMBAT_POLICY.dotInterval; }
      }
      if (a.source.StatusEffectEnemy || a.source.StatusEffectAlly || a.source.StatusEffectSelf) {
        a.statusTick -= activeTime;
        if (a.statusTick <= COMBAT_POLICY.epsilon && a.duration >= -COMBAT_POLICY.epsilon) this.applyAreaStatuses(a);
      }
      if (a.duration <= COMBAT_POLICY.epsilon) {
        if (a.source.Type === 'DelayedDamage') this.applyArea(a);
        this.areas.splice(i, 1);
        this.emit('effect', a, 0, a.team, { kind: 'area', name: a.source.Name, trigger: 'RemoveEffect', angle: a.angle, ownerId: a.owner });
        for (const key of ['ChainAreaEffect', 'ChainAreaEffect2', 'ChainAreaEffect3']) if (a.source[key]) this.spawnArea(a.source[key], { owner: a.owner, team: a.team, damage: a.damage, super: a.ultimate, chainDepth: a.chainDepth, vx: Math.cos(a.angle), vy: Math.sin(a.angle) }, a);
      }
    }
    for (const [key, until] of this.areaImmunity) if (until <= this.time) this.areaImmunity.delete(key);
  }

  private areaReaches(area: Area, target: Fighter | TrainingTarget) {
    const collisionRadius = 'brawler' in target ? targetCollisionRadius(target.brawler.character) : targetCollisionRadius(target.character);
    return distance(area, target) <= area.radius + collisionRadius && (!sourceFlag(area.source.RequireLineOfSight) || this.grid.lineClear(area, target));
  }

  private applyArea(area: Area) {
    const repeat = ['Dot', 'Hot', 'HotAndDot'].includes(area.source.Type);
    for (const fighter of [...this.fighters, ...this.trainingTargets]) {
      if (fighter.hp <= 0 || 'dash' in fighter && fighter.dash?.jump || !this.areaReaches(area, fighter)) continue;
      const enemy = fighter.team !== area.team;
      if (!enemy && !['HealAndDamage', 'Hot', 'HotAndDot'].includes(area.source.Type) || enemy && area.source.Type === 'Hot') continue;
      if (!repeat && (area.skipInitial.has(fighter.id) || area.affected.has(fighter.id))) continue;
      const key = `${fighter.id}:${area.owner}:${area.source.Name}`;
      if (this.areaImmunity.get(key)! > this.time + COMBAT_POLICY.epsilon) continue;
      if (enemy) this.damage(fighter, area.damage, area.owner, area.ultimate);
      else if ('brawler' in fighter) {
        const percent = sourceNumber(area.source, 'CustomValue') || COMBAT_UNITS.percent;
        const healing = Math.min(fighter.maxHp - fighter.hp, area.damage * percent / COMBAT_UNITS.percent);
        if (healing > 0) { fighter.hp += healing; this.emit('heal', fighter, healing, fighter.team); }
      } else continue;
      area.affected.add(fighter.id);
      this.emit('effect', fighter, 0, area.team, { kind: 'area', name: area.source.Name, trigger: 'HitEffect', angle: area.angle, ownerId: area.owner });
      const immunity = sourceSeconds(sourceNumber(area.source, 'SameAreaEffectCanNotDamageMs'));
      if (immunity > 0) this.areaImmunity.set(key, this.time + immunity);
      if (enemy && 'brawler' in fighter && sourceNumber(area.source, 'PushbackStrength') > 0) {
        const angle = direction(area, fighter), push = sourceNumber(area.source, 'PushbackStrength') / RULES.unitsPerTile;
        this.move(fighter, Math.cos(angle) * push, Math.sin(angle) * push);
      }
    }
    for (const pet of this.pets) if (area.source.Type !== 'Hot' && pet.hp > 0 && pet.team !== area.team && !area.skipInitial.has(pet.id) && (repeat || !area.affected.has(pet.id)) && distance(area, pet) <= area.radius) { this.damagePet(pet, area.damage); area.affected.add(pet.id); }
    for (const crate of this.crates) if (area.source.Type !== 'Hot' && crate.hp > 0 && !area.skipInitial.has(crate.id) && (repeat || !area.affected.has(crate.id)) && distance(area, crate) <= area.radius) { this.damageCrate(crate, area.damage); area.affected.add(crate.id); }
  }

  private applyAreaStatuses(area: Area) {
    for (const fighter of this.fighters) {
      if (fighter.hp <= 0 || !this.areaReaches(area, fighter)) continue;
      const key = fighter.id === area.owner ? 'StatusEffectSelf' : fighter.team === area.team ? 'StatusEffectAlly' : 'StatusEffectEnemy';
      if (area.source[key]) this.applyStatus(fighter, area.source[key], area.owner, area.ultimate);
    }
    area.statusTick = sourceTicks(sourceNumber(area.source, 'StatusEffectTickInterval')) || (area.source.Name === STATUS_SUPERS.areas.SpeedyUltiArea.Name ? sourceTicks(STATUS_SUPER_POLICY.sampleIntervalTicks) : COMBAT_POLICY.dotInterval);
  }

  private applyStatus(target: Fighter, name: string, ownerId: number, ultimate: boolean) {
    const source = this.data.schemas?.statuses?.[name];
    if (!source || sourceNumber(source, 'DurationTicks') <= 0) { this.unresolvedEffects.add(`status:${name}:missing-or-duration`); return; }
    const owner = this.fighters.find(f => f.id === ownerId);
    if (target.hp <= 0 || target.shield > 0 && owner?.team !== target.team) return;
    const existing = target.statuses.find(status => status.source.Name === name && status.owner === ownerId);
    if (existing && sourceFlag(source.Refreshable) && !sourceFlag(source.Stacking)) { existing.remaining = sourceTicks(sourceNumber(source, 'DurationTicks')); return; }
    if (existing && !sourceFlag(source.Stacking)) return;
    const damage = sourceNumber(source, 'Damage') * (sourceFlag(source.ScaleWithBuffs) ? 1 + (owner?.power ?? 0) * 0.1 : 1);
    const healing = sourceNumber(source, 'Healing') * (sourceFlag(source.ScaleWithBuffs) ? 1 + (owner?.power ?? 0) * 0.1 : 1);
    const status = { source, owner: ownerId, ultimate, remaining: sourceTicks(sourceNumber(source, 'DurationTicks')), tick: sourceTicks(sourceNumber(source, 'TriggerRate')), damage, healing, chargeScale: sourceNumber(source, 'UltiChargePercent') / COMBAT_UNITS.percent };
    target.statuses.push(status);
    if (sourceFlag(source.TriggerOnFirstTick)) this.triggerStatus(target, status);
    if (source.DamageMaxHealthPercent || source.Components || source.ActionsOnTrigger || source.DamageReceivedBoostPercent || source.DamageReceivedBoostAbsolute || source.BooleanAttributes && source.BooleanAttributes !== 'NotForObjects') this.unresolvedEffects.add(`status:${name}:additional-behavior`);
  }

  private triggerStatus(fighter: Fighter, status: Fighter['statuses'][number]) {
    if (status.damage > 0) this.damage(fighter, status.damage, status.owner, status.ultimate, status.chargeScale);
    if (status.healing > 0 && fighter.hp > 0) {
      const healing = Math.min(fighter.maxHp - fighter.hp, status.healing);
      if (healing > 0) { fighter.hp += healing; this.emit('heal', fighter, healing, fighter.team); }
    }
  }

  private stepStatuses(fighter: Fighter, dt: number) {
    for (let i = fighter.statuses.length - 1; i >= 0; i--) {
      const status = fighter.statuses[i], active = Math.min(dt, status.remaining);
      status.remaining -= dt; status.tick -= active;
      const interval = sourceTicks(sourceNumber(status.source, 'TriggerRate'));
      if (interval > 0) while (status.tick <= COMBAT_POLICY.epsilon && fighter.hp > 0) {
        this.triggerStatus(fighter, status);
        status.tick += interval;
      }
      if (fighter.hp <= 0) { fighter.statuses = []; break; }
      if (status.remaining <= COMBAT_POLICY.epsilon) fighter.statuses.splice(i, 1);
    }
  }

  private stepPickups(dt: number) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += dt;
      if (p.age < 0.3) continue;
      const collector = this.fighters.find(f => f.hp > 0 && distance(f, p) < RULES.pickupRadius);
      if (!collector) continue;
      if (p.kind === 'gem') collector.gems += p.amount;
      else { collector.power += p.amount; collector.maxHp += 400 * p.amount; collector.hp += 400 * p.amount; }
      this.emit('pickup', p, p.amount, collector.team);
      this.pickups.splice(i, 1);
    }
  }

  private stepPoison(dt: number) {
    this.poisonTick += dt;
    if (this.poisonTick < 1) return;
    this.poisonTick = 0;
    for (const f of this.fighters) if (f.hp > 0 && (f.x < this.poisonInset || f.y < this.poisonInset || f.x > this.grid.width - this.poisonInset || f.y > this.grid.height - this.poisonInset)) {
      f.shield = 0;
      this.damage(f, RULES.poisonDamage, -1);
    }
  }

  private stepWin(dt: number) {
    if (this.mode === 'Training') return;
    if (this.ball) {
      if (this.time >= this.timeLimit) {
        const team = this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : -1;
        if (team < 0 && !this.ball.overtime) { this.ball.beginOvertime(this.time); this.emit('overtime', this.ball); }
        else this.finish(team, team === this.player.team, team === this.player.team ? 1 : 2);
      }
      return;
    }
    if (this.mode === 'Showdown') {
      if (this.player.hp <= 0 || this.alive.length <= 1 || this.time >= this.timeLimit) {
        const rank = this.playerRank || (this.player.hp > 0 ? 1 : 10);
        this.finish(this.player.team, rank <= 4, rank);
      }
      return;
    }
    if (this.mode === 'GemGrab') {
      this.score[0] = this.fighters.filter(f => f.team === 0).reduce((s, f) => s + f.gems, 0);
      this.score[1] = this.fighters.filter(f => f.team === 1).reduce((s, f) => s + f.gems, 0);
      const leading = this.score[0] >= RULES.gemsToWin && this.score[0] > this.score[1] ? 0 : this.score[1] >= RULES.gemsToWin && this.score[1] > this.score[0] ? 1 : -1;
      if (leading !== this.countdownTeam) { this.countdown = RULES.countdownSeconds; this.countdownTeam = leading; }
      if (leading >= 0) {
        this.countdown -= dt;
        if (this.countdown <= 0) this.finish(leading, leading === this.player.team, leading === this.player.team ? 1 : 2);
      }
    }
    if (this.time >= this.timeLimit || this.mode === 'Bounty' && Math.max(...this.score) >= 20) {
      const team = this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : -1;
      this.finish(team, team === this.player.team, team === this.player.team ? 1 : 2);
    }
  }

  private finish(team: number, victory: boolean, rank: number) {
    if (this.mode === 'Training') return;
    this.result = { team, victory, rank, kills: this.player.kills, trophyChange: this.ranked ? this.mode === 'Showdown' ? [10, 8, 6, 4, 2, 0, -2, -4, -6, -8][rank - 1] : victory ? 8 : team === -1 ? 0 : -5 : 0, duration: this.time, mode: this.mode, ranked: this.ranked };
  }
}

export function createTrainingGroundMatch(data: GameData, sourceArena: TrainingArena, brawlerId: string, runtimeLayout: TrainingGroundRuntimeLayout, seed = Date.now(), playerName = 'Player') {
  validateTrainingGroundLayout(sourceArena, runtimeLayout);
  const arena: TrainingArena = { ...sourceArena, rows: [...runtimeLayout.mapRows] };
  return new Match(data, arena, brawlerId, 'Normal', seed, playerName, false, runtimeLayout);
}
