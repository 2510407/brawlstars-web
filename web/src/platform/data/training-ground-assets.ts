import type { GameData, TrainingArena, TrainingGroundRuntimeLayout } from '../../game/core/types';
import { TRAINING_GROUND_LAYOUT } from '../../game/modes/training-layout-build';
import { validateTrainingGroundLayout } from '../../game/modes/training-mode';
import { prepareTrainingGroundEnvironment } from '../../render/terrain/training-environment';
import { TrainingTargetActorLibrary } from '../../render/actors/training-target-actors';
import type { ModelLibrary } from '../../render/actors/models';
import { TrainingFooterLibrary } from '../../ui/combat/native-training-controls';

export type TrainingGroundLayout = TrainingGroundRuntimeLayout & { sourceArena: TrainingArena };

export async function loadTrainingGroundLayout(): Promise<TrainingGroundLayout> {
  const response = await fetch(TRAINING_GROUND_LAYOUT.path);
  if (!response.ok) throw new Error(`Training layout HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  if (actual !== TRAINING_GROUND_LAYOUT.sha256) throw new Error('Training layout identity changed');
  const layout = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as TrainingGroundLayout;
  validateTrainingGroundLayout(layout.sourceArena, layout);
  return layout;
}

export async function prepareTrainingGroundAssets(game: GameData, models: ModelLibrary) {
  const layout = await loadTrainingGroundLayout();
  const themeGame = await prepareTrainingGroundEnvironment(game, models);
  const theme = themeGame.themes.find(row => row.source.Name === layout.sourceArena.LocationTheme);
  const musicTheme = theme?.source.Music && game.themes.find(row => row.source.Music === theme.source.Music);
  if (!musicTheme) throw new Error('Training source music has no published binding');
  const footer = await TrainingFooterLibrary.load();
  const actors = await TrainingTargetActorLibrary.load(themeGame);
  return { game: themeGame, layout, actors, footer, musicTheme: musicTheme.source.Name };
}
