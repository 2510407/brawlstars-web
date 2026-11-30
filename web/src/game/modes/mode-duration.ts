import type { GameData, Mode } from '../core/types';
import { MODE_RESPAWN_SOURCE } from './mode-respawn';

export const MODE_DURATION_SOURCE = {
  build: MODE_RESPAWN_SOURCE.build,
  csvSha256: MODE_RESPAWN_SOURCE.csvSha256,
  field: 'BattleTicks',
  logicHz: 20,
  seconds: { GemGrab: 210, Bounty: 120, BrawlBall: 210, Showdown: 800 },
} as const;

export function modeDurationSeconds(build: GameData['build'], mode: Mode): number {
  if (build.version !== MODE_DURATION_SOURCE.build.version || build.sha !== MODE_DURATION_SOURCE.build.sha)
    throw new Error('Mode duration belongs to a different APK build');
  const seconds = MODE_DURATION_SOURCE.seconds[mode];
  if (!Number.isSafeInteger(seconds) || seconds <= 0)
    throw new Error(`Mode duration source is unresolved: ${String(mode)}`);
  return seconds;
}
