import type { Arena, GameData, TrainingArena, TrainingGroundRuntimeLayout, TrainingTarget, TrainingTargetSpawn, Vec } from '../core/types';

export const TRAINING_MODE_SOURCE = {
  buildVersion: '70.647.1',
  buildFingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  location: 'Training',
  map: 'Training',
  theme: 'OldTownTutorial',
  variationId: 13,
  teamSize: 1,
  teamCount: 1,
  heroSelectionCount: 1,
  respawnSeconds: 5,
  battleTicks: 800,
  themeGeometryWidth: 21,
  themeGeometryHeight: 33,
  maxPowerLevel: 11,
  initialSuperCharge: 1,
  dummyRows: {
    167: { characterId: 'TrainingDummySmall', actorPackageId: 'MeleeFastBotDefault' },
    168: { characterId: 'TrainingDummyMedium', actorPackageId: 'MeleeBotDefault' },
    169: { characterId: 'TrainingDummyBig', actorPackageId: 'BossBotDefault' },
    170: { characterId: 'TrainingDummyShooting', actorPackageId: 'RangedBotDefault' },
  },
} as const;

export const TRAINING_DAMAGE_METER_POLICY = { windowSeconds: 1 } as const;

export type TrainingDummyCharacterId = (typeof TRAINING_MODE_SOURCE.dummyRows)[keyof typeof TRAINING_MODE_SOURCE.dummyRows]['characterId'];

const TRAINING_DUMMY_ROWS: Readonly<Record<number, { characterId: string; actorPackageId: string }>> = TRAINING_MODE_SOURCE.dummyRows;

export function trainingCharacterSource(characterInstanceId: number) {
  return TRAINING_DUMMY_ROWS[characterInstanceId] ?? null;
}

export function trainingPowerMultiplier(powerLevel: number) {
  if (!Number.isSafeInteger(powerLevel) || powerLevel < 1 || powerLevel > TRAINING_MODE_SOURCE.maxPowerLevel) {
    throw new RangeError(`Unsupported Training Grounds power level: ${powerLevel}`);
  }
  return 1 + (powerLevel - 1) / 10;
}

export function isTrainingArena(arena: Arena | TrainingArena): arena is TrainingArena {
  return arena.GameModeVariation === 'Training'
    && arena.Name === TRAINING_MODE_SOURCE.location
    && arena.Map === TRAINING_MODE_SOURCE.map
    && arena.LocationTheme === TRAINING_MODE_SOURCE.theme;
}

export function validateTrainingGroundLayout(arena: TrainingArena, layout: TrainingGroundRuntimeLayout) {
  if (!isTrainingArena(arena)) throw new Error('Training mode requires the source Training/OldTownTutorial arena and variation');
  if (layout.buildFingerprint !== TRAINING_MODE_SOURCE.buildFingerprint || !layout.snapshotPath.trim()) {
    throw new Error('Training layout must be tied to the pinned APK and a native world-state snapshot');
  }
  const mapHeight = layout.mapRows.length;
  const mapWidth = layout.mapRows[0]?.length ?? 0;
  if (mapWidth < 1 || mapHeight < 1 || layout.mapRows.some(row => row.length !== mapWidth)) {
    throw new Error('Training runtime tile map must have a non-empty rectangular native TileMap');
  }
  if (!inside(layout.playerSpawn, mapWidth, mapHeight)) {
    throw new Error('Training player spawn is outside the native world grid');
  }
  if (layout.targets.length !== 4) throw new Error(`Expected four Training Ground target objects, got ${layout.targets.length}`);
  const objectIds = new Set<number>();
  for (const target of layout.targets) {
    if (!Number.isSafeInteger(target.nativeObjectId) || target.nativeObjectId <= 0 || objectIds.has(target.nativeObjectId)) {
      throw new Error('Training targets require unique native object IDs');
    }
    objectIds.add(target.nativeObjectId);
    if (!trainingCharacterSource(target.characterInstanceId)) {
      throw new Error(`Unsupported native Training dummy CharacterDataRef: ${target.characterInstanceId}`);
    }
    if (!Number.isSafeInteger(target.team) || target.team === 0) throw new Error('Training targets must retain their native non-player team');
    if (!inside(target, mapWidth, mapHeight)) {
      throw new Error(`Training target ${target.nativeObjectId} is outside the native world grid`);
    }
  }
}

function inside(point: Vec, width: number, height: number) {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x < width && point.y >= 0 && point.y < height;
}

export function createTrainingTargets(data: GameData, spawns: readonly TrainingTargetSpawn[]): TrainingTarget[] {
  return spawns.map((spawn, index) => {
    const source = trainingCharacterSource(spawn.characterInstanceId);
    if (!source) throw new Error(`Unsupported native Training dummy CharacterDataRef: ${spawn.characterInstanceId}`);
    const character = data.schemas?.characters[source.characterId];
    if (!character || character.Name !== source.characterId || Number(character.InstanceID) !== spawn.characterInstanceId) {
      throw new Error(`Training character data is unresolved: ${source.characterId}/${spawn.characterInstanceId}`);
    }
    if (character.DefaultSkin !== source.actorPackageId) throw new Error(`Training actor skin does not match source character: ${source.characterId}`);
    const maxHp = Number(character.Hitpoints);
    if (!Number.isSafeInteger(maxHp) || maxHp <= 0) throw new Error(`Invalid Training target HP: ${source.characterId}`);
    const spawnPoint = { x: spawn.x, y: spawn.y };
    return {
      id: 0x7fff0000 + index,
      nativeObjectId: spawn.nativeObjectId,
      team: spawn.team,
      characterInstanceId: spawn.characterInstanceId,
      characterId: source.characterId,
      character,
      actorPackageId: source.actorPackageId,
      x: spawn.x,
      y: spawn.y,
      spawn: spawnPoint,
      hp: maxHp,
      maxHp,
      respawn: 0,
      lastCombat: -10,
    };
  });
}

export class TrainingDamageMeter {
  private readonly samples: Array<{ time: number; amount: number }> = [];

  record(time: number, amount: number) {
    if (!Number.isFinite(time) || !Number.isFinite(amount) || amount <= 0) return;
    this.samples.push({ time, amount });
    this.prune(time);
  }

  read(time: number) {
    if (!Number.isFinite(time)) return 0;
    this.prune(time);
    const total = this.samples.reduce((sum, sample) => sum + sample.amount, 0);
    return Math.max(0, Math.round(total / TRAINING_DAMAGE_METER_POLICY.windowSeconds));
  }

  clear() { this.samples.length = 0; }

  private prune(time: number) {
    const cutoff = time - TRAINING_DAMAGE_METER_POLICY.windowSeconds;
    while (this.samples.length && this.samples[0].time <= cutoff) this.samples.shift();
  }
}
