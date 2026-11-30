import type { GameData, Mode } from '../core/types';

export const MODE_RESPAWN_SOURCE = {
  build: { version: '70.647.1', sha: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2' },
  csvSha256: '261d66ad9170b6779b92e0cf86d2600fc34c89f890df1aa9bf4d6ec15ee09dd6',
  field: 'RespawnSeconds',
  unit: 'seconds',
  modes: {
    GemGrab: { name: 'GemGrab', shortName: 'GemGrab', variation: 0, respawnSeconds: 5 },
    Bounty: { name: 'Bounty', shortName: 'Bounty', variation: 3, respawnSeconds: 3 },
    BrawlBall: { name: 'BrawlBall', shortName: 'BrawlBall', variation: 5, respawnSeconds: 7 },
    Showdown: { name: 'Showdown', shortName: 'Solo SD', variation: 6, respawnSeconds: -1 }
  }
} as const;

export function modeRespawnSeconds(build: GameData['build'], mode: Mode): number {
  if (build.version !== MODE_RESPAWN_SOURCE.build.version || build.sha !== MODE_RESPAWN_SOURCE.build.sha) {
    throw new Error('Mode respawn values belong to a different APK build');
  }
  const source = MODE_RESPAWN_SOURCE.modes[mode];
  if (!source || !Number.isSafeInteger(source.respawnSeconds) || source.respawnSeconds < -1) {
    throw new Error(`Mode respawn source is unresolved: ${String(mode)}`);
  }
  return source.respawnSeconds;
}
