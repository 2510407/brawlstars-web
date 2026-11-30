import type { Arena, BrawlerData, Difficulty, GameData, Mode } from '../../game/core/types';
import type { Profile } from '../profile/profile';

const SUPPORTED_MODES = ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'] as const satisfies readonly Mode[];
const DIFFICULTIES = ['Easy', 'Normal', 'Hard'] as const satisfies readonly Difficulty[];
const FRIENDLY_KIND = 'friendly' as const;

export const FRIENDLY_LABELS = Object.freeze({ battle: 'Friendly Battle' });

export interface FriendlyRoom {
  readonly arenaName: string;
  readonly brawlerId: string;
  readonly difficulty: Difficulty;
}

export interface FriendlyPlan {
  readonly arena: Arena;
  readonly brawler: BrawlerData;
  readonly difficulty: Difficulty;
  readonly kind: typeof FRIENDLY_KIND;
  readonly ranked: false;
}

function supportedMode(value: unknown): value is Mode {
  return SUPPORTED_MODES.includes(value as Mode);
}

function isArenaForFriendlyBattle(arena: Arena | undefined): arena is Arena {
  return !!arena && supportedMode(arena.GameModeVariation);
}

function freezeRoom(room: FriendlyRoom): FriendlyRoom {
  return Object.freeze({
    arenaName: room.arenaName,
    brawlerId: room.brawlerId,
    difficulty: room.difficulty,
  });
}

function findFriendlyArena(game: GameData, arenaName: string): Arena | undefined {
  const arena = game.maps.find(candidate => candidate.Name === arenaName);
  return isArenaForFriendlyBattle(arena) ? arena : undefined;
}

function findFriendlyBrawler(game: GameData, brawlerId: string): BrawlerData | undefined {
  return game.roster.find(candidate => candidate.id === brawlerId);
}

function copyRow(row: Record<string, string> | undefined) {
  return row ? { ...row } : undefined;
}

function copyArena(arena: Arena): Arena {
  return { ...arena, rows: [...arena.rows] };
}

function copyBrawler(brawler: BrawlerData): BrawlerData {
  return {
    ...brawler,
    character: { ...brawler.character },
    weapon: { ...brawler.weapon },
    super: { ...brawler.super },
    projectile: { ...brawler.projectile },
    superProjectile: { ...brawler.superProjectile },
    ...(brawler.projectileVariants ? { projectileVariants: brawler.projectileVariants.map(row => ({ ...row })) } : {}),
    ...(brawler.superProjectileVariants ? { superProjectileVariants: brawler.superProjectileVariants.map(row => ({ ...row })) } : {}),
    ...(copyRow(brawler.skin) ? { skin: copyRow(brawler.skin)! } : {}),
    ...(copyRow(brawler.skinConf) ? { skinConf: copyRow(brawler.skinConf)! } : {}),
    ...(brawler.animationAliases ? { animationAliases: { ...brawler.animationAliases } } : {}),
    ...(copyRow(brawler.attackCard) ? { attackCard: copyRow(brawler.attackCard)! } : {}),
    ...(copyRow(brawler.superCard) ? { superCard: copyRow(brawler.superCard)! } : {}),
  };
}

export function createFriendlyRoom(game: GameData, profile: Profile): FriendlyRoom {
  const profileArena = typeof profile.arena === 'string'
    ? findFriendlyArena(game, profile.arena)
    : undefined;
  const arena = profileArena ?? game.maps.find(candidate =>
    candidate.GameModeVariation === 'GemGrab' && isArenaForFriendlyBattle(candidate),
  );
  if (!arena) throw new Error('Friendly Battle requires a source Gem Grab arena.');

  const selectedBrawler = typeof profile.selected === 'string'
    ? findFriendlyBrawler(game, profile.selected)
    : undefined;
  const brawler = selectedBrawler ?? game.roster.find(candidate => candidate.character.Name === 'ShotgunGirl');
  if (!brawler) throw new Error('Friendly Battle requires a source ShotgunGirl roster entry.');

  const difficulty = DIFFICULTIES.includes(profile.difficulty)
    ? profile.difficulty
    : 'Normal';
  return freezeRoom({ arenaName: arena.Name, brawlerId: brawler.id, difficulty });
}

export function setFriendlyMap(room: FriendlyRoom, game: GameData, arenaName: string): FriendlyRoom {
  const arena = findFriendlyArena(game, arenaName);
  if (!arena) throw new Error(`Unknown or unsupported friendly arena: ${arenaName}`);
  return freezeRoom({ ...room, arenaName: arena.Name });
}

export function setFriendlyBrawler(room: FriendlyRoom, game: GameData, brawlerId: string): FriendlyRoom {
  const brawler = findFriendlyBrawler(game, brawlerId);
  if (!brawler) throw new Error(`Unknown friendly brawler: ${brawlerId}`);
  return freezeRoom({ ...room, brawlerId: brawler.id });
}

export function friendlyPlan(room: FriendlyRoom, game: GameData): FriendlyPlan {
  const arena = findFriendlyArena(game, room.arenaName);
  if (!arena) throw new Error(`Friendly room arena is no longer available: ${room.arenaName}`);

  const brawler = findFriendlyBrawler(game, room.brawlerId);
  if (!brawler) throw new Error(`Friendly room brawler is no longer available: ${room.brawlerId}`);
  if (!DIFFICULTIES.includes(room.difficulty)) throw new Error('Friendly room difficulty is invalid.');

  return Object.freeze({ arena: copyArena(arena), brawler: copyBrawler(brawler), difficulty: room.difficulty, kind: FRIENDLY_KIND, ranked: false });
}
