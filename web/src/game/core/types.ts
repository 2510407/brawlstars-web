export type Row = Record<string, string>;
export type Mode = 'GemGrab' | 'Showdown' | 'Bounty' | 'BrawlBall';
export type MatchMode = Mode | 'Training';
export type Difficulty = 'Easy' | 'Normal' | 'Hard';
export type Vec = { x: number; y: number };
export interface BrawlerData {
  id: string;
  name: string;
  model: string;
  character: Row;
  weapon: Row;
  super: Row;
  projectile: Row;
  superProjectile: Row;
  projectileVariants?: Row[];
  superProjectileVariants?: Row[];
  skin?: Row;
  skinConf?: Row;
  animationAliases?: Record<string, string>;
  rarity?: string;
  rarityIndex?: number;
  order?: number | null;
  attackCard?: Row;
  superCard?: Row;
}
export interface Arena {
  Name: string;
  TID?: string;
  Map: string;
  displayName: string;
  LocationTheme: string;
  GameModeVariation: Mode;
  rows: string[];
  modifierIndices?: readonly number[];
}
export type TrainingArena = Omit<Arena, 'GameModeVariation'> & { GameModeVariation: 'Training' };
export interface GameData {
  build: { version: string; sha: string };
  roster: BrawlerData[];
  maps: Arena[];
  tiles: Row[];
  globals: Row[];
  areas: Row[];
  pets: { id: string; character: Row; model: string }[];
  themes: { source: Row; models: Record<string, string> }[];
  environmentModels: Record<string, string>;
  specialTileModels?: Record<string, string>;
  brawlBall?: { mode: Row; carryable: Row; character: Row; weapon: Row; ultimate: Row; projectile: Row; eventSlot: Row };
  schemas?: { characters: Record<string, Row>; skills: Record<string, Row>; projectiles: Record<string, Row>; statuses?: Record<string, Row> };
}
export interface InputState {
  move: Vec;
  aim: Vec | null;
  aimOffset?: Vec | null;
  shoot: boolean;
  super: boolean;
  auto: boolean;
}
export interface KillRecord {
  id: number; killer: string; victim: string; killerId: number; victimId: number;
  killerBrawler: string; victimBrawler: string;
  time: number; team: number; victimTeam: number; score: number;
}
export interface Fighter extends Vec {
  id: number;
  team: number;
  name: string;
  brawler: BrawlerData;
  hp: number;
  maxHp: number;
  ammo: number;
  superCharge: number;
  angle: number;
  moving: boolean;
  lastCombat: number;
  cooldown: number;
  respawn: number;
  shield: number;
  gems: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  power: number;
  powerLevel: number;
  attackTime: number;
  path: Vec[];
  nextThink: number;
  target: Vec | null;
  burst: { remaining: number; timer: number; angle: number; super: boolean; aim: Vec } | null;
  dash: { remaining: number; speed: number; damage: number; hit: Set<number>; jump: boolean; origin: Vec; ultimate?: boolean; destroysWalls?: boolean; impactRadius?: number } | null;
  statuses: CombatStatus[];
}
export interface TrainingTarget extends Vec {
  id: number;
  nativeObjectId: number;
  team: number;
  characterInstanceId: number;
  characterId: string;
  character: Row;
  actorPackageId: string;
  hp: number;
  maxHp: number;
  respawn: number;
  lastCombat: number;
  spawn: Vec;
}
export interface TrainingTargetSpawn extends Vec {
  nativeObjectId: number;
  characterInstanceId: number;
  team: number;
}
export interface TrainingGroundRuntimeLayout {
  buildFingerprint: string;
  snapshotPath: string;
  mapRows: readonly string[];
  playerSpawn: Vec;
  targets: readonly TrainingTargetSpawn[];
}
export interface Bullet extends Vec {
  id: number;
  owner: number;
  team: number;
  vx: number;
  vy: number;
  remaining: number;
  maxDistance: number;
  radius: number;
  damage: number;
  super: boolean;
  kind: string;
  hit: Set<number>;
  bounces: number;
  piercing: boolean;
  breakWalls: boolean;
  aim: Vec;
  source: Row;
  origin: Vec;
  traveled: number;
  age: number;
  landed: boolean;
  chainDepth: number;
  flightDuration: number;
  specialTrailState: number;
  originHeight?: number;
  summon?: { kind: Pet['kind']; angle: number };
}
export interface Pickup extends Vec { id: number; kind: 'gem' | 'power'; amount: number; age: number }
export interface CombatStatus { source: Row; owner: number; ultimate: boolean; remaining: number; tick: number; damage: number; healing: number; chargeScale: number }
export interface Area extends Vec {
  followOwner?: number;
  id: number; owner: number; team: number; radius: number; duration: number; tick: number; damage: number; slow: boolean;
  source: Row; initialDuration: number; startRadius: number; endRadius: number; ultimate: boolean; angle: number; chainDepth: number;
  statusTick: number; skipInitial: Set<number>; affected: Set<number>;
  updatedAt: number;
}
export interface Pet extends Vec { id: number; owner: number; team: number; hp: number; maxHp: number; kind: 'bear' | 'turret' | 'cannon'; cooldown: number; path: Vec[]; nextThink: number; angle: number; moving: boolean; attackSequence: number }
export interface VisualTrigger {
  kind: 'projectile' | 'area' | 'effect' | 'summon' | 'skill' | 'attack'; name: string;
  trigger: 'HitEffectChar' | 'HitEffectEnv' | 'MaxRangeReachedEffect' | 'Effect' | 'RemoveEffect' | 'HitEffect' | 'SpawnEffect' | 'AutoAttackStartEffect' | 'TakeDamageEffect' | 'DeathEffect' | 'UseEffect' | 'AttackEffect';
  role?: 'weapon' | 'super';
  angle: number;
  entityId?: number;
  ownerId?: number;
}
export interface CombatEvent extends Vec { id: number; type: 'damage' | 'heal' | 'death' | 'shot' | 'super' | 'pickup' | 'wall' | 'effect' | 'goal' | 'overtime' | 'ball-kick' | 'ball-catch'; value: number; team: number; time: number; presentationTime?: number; visual?: VisualTrigger }
export interface Crate extends Vec { id: number; hp: number; maxHp: number }
export interface MatchResult { victory: boolean; rank: number; kills: number; trophyChange: number; duration: number; mode: Mode; team: number; ranked: boolean }
