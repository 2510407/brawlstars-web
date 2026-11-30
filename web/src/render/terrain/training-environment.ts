import type { GameData } from '../../game/core/types';
import { TRAINING_MODE_SOURCE } from '../../game/modes/training-mode';
import type { ModelLibrary } from '../actors/models';

const RELEASE = {
  id: '8f7162a440bbdf7819763aa2799fda197d8ee19a86858c97a0467afbdcdbc707',
  descriptor: '/assets/native/training_ground_theme/8f7162a440bbdf7819763aa2799fda197d8ee19a86858c97a0467afbdcdbc707/descriptor.json',
  descriptorSha256: '5ac6c8cb8e17629a7c0b4da7d5a0076dd0097615c017cdd3fc585519578d549d',
  themeSha256: '3bccb6a142aa1117436655eb045a6df83f0ddd083197583c5196aa3e1b7edf87',
  materialsSha256: 'c07df9558ed5125381c1ca4651e3c0eb8f689cb2d9b4f40df2ef8ecb50e74209',
} as const;

type TrainingThemePackage = {
  schemaVersion: number;
  kind: string;
  releaseId: string;
  apkSha256: string;
  build: GameData['build'];
  locationTheme: Record<string, unknown> & { Name: string };
  themeModels: Record<string, string>;
  environmentModels: Record<string, string>;
  models: Record<string, { modelPath: string; modelSha256: string }>;
  materials: { path: string; sha256: string };
};

async function pinnedJson<T>(path: string, expected: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Training environment resource HTTP ${response.status}: ${path}`);
  const bytes = await response.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (hash !== expected) throw new Error(`Training environment resource identity changed: ${path}`);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;
}

export async function prepareTrainingGroundEnvironment(game: GameData, models: ModelLibrary): Promise<GameData> {
  if (game.build.version !== TRAINING_MODE_SOURCE.buildVersion || game.build.sha !== TRAINING_MODE_SOURCE.buildFingerprint) {
    throw new Error('Training environment belongs to a different APK build');
  }
  const descriptor = await pinnedJson<{
    schemaVersion: number; releaseId: string; path: string; sha256: string; materialsPath: string; materialsSha256: string;
    apkSha256: string; build: GameData['build']; modelIds: string[];
  }>(RELEASE.descriptor, RELEASE.descriptorSha256);
  const prefix = `/assets/native/training_ground_theme/${RELEASE.id}/`;
  if (descriptor.schemaVersion !== 1 || descriptor.releaseId !== RELEASE.id || descriptor.path !== `${prefix}theme.json`
    || descriptor.sha256 !== RELEASE.themeSha256 || descriptor.materialsPath !== `${prefix}environment.json`
    || descriptor.materialsSha256 !== RELEASE.materialsSha256 || descriptor.apkSha256 !== TRAINING_MODE_SOURCE.apkSha256
    || descriptor.build.version !== game.build.version || descriptor.build.sha !== game.build.sha || descriptor.modelIds.length !== 17) {
    throw new Error('Training environment descriptor identity changed');
  }
  const source = await pinnedJson<TrainingThemePackage>(descriptor.path, RELEASE.themeSha256);
  if (source.schemaVersion !== 1 || source.kind !== 'native-training-ground-theme' || source.releaseId !== RELEASE.id
    || source.apkSha256 !== TRAINING_MODE_SOURCE.apkSha256 || source.build.version !== game.build.version || source.build.sha !== game.build.sha
    || source.locationTheme.Name !== TRAINING_MODE_SOURCE.theme || source.materials.path !== descriptor.materialsPath
    || source.materials.sha256 !== descriptor.materialsSha256 || Object.keys(source.models).length !== 17
    || Object.keys(source.themeModels).length !== 19 || descriptor.modelIds.some(id => !source.environmentModels[id] || !source.models[id])) {
    throw new Error('Training environment package closure is incomplete or belongs to another source');
  }
  for (const [id, model] of Object.entries(source.models)) {
    if (model.modelPath !== source.environmentModels[id] || !model.modelPath.startsWith('/assets/')) {
      throw new Error(`Training environment model binding changed: ${id}`);
    }
  }
  const themeModelIds = Object.values(source.themeModels);
  if (new Set(themeModelIds).size !== 17 || themeModelIds.some(id => !source.models[id])) {
    throw new Error('Training source theme model references do not resolve');
  }
  for (const [id, path] of Object.entries(source.environmentModels)) {
    if (game.environmentModels[id] && game.environmentModels[id] !== path) throw new Error(`Training environment path conflicts with base data: ${id}`);
  }
  const themes = game.themes.filter(theme => theme.source.Name !== TRAINING_MODE_SOURCE.theme);
  const overlay: GameData = {
    ...game,
    themes: [...themes, { source: source.locationTheme as GameData['themes'][number]['source'], models: source.themeModels }],
    environmentModels: { ...game.environmentModels, ...source.environmentModels },
  };
  await models.environmentMaterials.load(game.build, descriptor.materialsPath, descriptor.materialsSha256, false);
  for (const [id, path] of Object.entries(source.environmentModels)) {
    const identity = models.environmentMaterials.modelIdentity(id);
    if (!identity || identity.model !== path || identity.modelSha256 !== source.models[id].modelSha256) {
      throw new Error(`Training environment material/model identity changed: ${id}`);
    }
    models.environmentMaterials.require(id);
  }
  models.registerPaths(source.environmentModels);
  await models.ensure([...new Set([...models.arenaModelIds(), ...themeModelIds])]);
  return overlay;
}
