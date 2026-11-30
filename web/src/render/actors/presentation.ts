import { PerspectiveCamera } from 'three';
import type { BrawlerData, Row } from '../../game/core/types';

export const PRESENTATION_BUILD = {
  version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  fov: 20, near: 10.5, far: 1050, eye: [0, 5, 105], target: [0, 0, 0],
  percent: 0.01, defaultScale: 1,
  nativeRootReflectsY: true,
  profilePhaseSteps: 100, profilePhaseStepSeconds: 0.02,
  contexts: { home: 5, hero: 3, profile: 7, result: 5 },
  columns: { home: 'HomeScreenScale', hero: 'FitToBoxScale', profile: 'BattleIntroScale', result: 'HomeScreenScale' }
} as const;

export type PresentationContext = keyof typeof PRESENTATION_BUILD.contexts;
export type PresentationSource = Pick<BrawlerData, 'id' | 'character' | 'skin'>;
export interface PresentationCompanion extends PresentationSource {
  model: string; skinConf: Row; animationAliases: Record<string, string>;
  face: { path: string; size: [number, number] } | null;
}
export interface PresentationManifest {
  build: { version: string; sha: string }; owners: Record<string, string>;
  actors: Record<string, PresentationCompanion>;
}
export interface PresentationSlot {
  x: number; y: number; width: number; height: number;
  context: PresentationContext;
}

export function profileStartPhase(random = Math.random()) {
  if (!Number.isFinite(random) || random < 0 || random >= 1) throw new Error('Invalid favorite animation random sample');
  return Math.floor(random * PRESENTATION_BUILD.profilePhaseSteps) * PRESENTATION_BUILD.profilePhaseStepSeconds;
}

function sourceNumber(row: Row, key: string) {
  if (!Object.hasOwn(row, key)) throw new Error(`Native presentation column is missing: ${key}`);
  const text = row[key].trim();
  if (text && (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text)))) throw new Error(`Invalid native presentation value: ${key}=${text}`);
  return text ? Number(text) : 0;
}

export function hasPresentationCompanion(source: PresentationSource, context: PresentationContext) {
  const always = source.character.AlwaysShowWithPet === 'true';
  return !!source.skin?.PetSkin && (always || context === 'hero' && source.character.ShowPetInHeroScreen === 'true');
}

export function presentationTransform(brawler: PresentationSource, context: PresentationContext, owner = brawler) {
  const value = sourceNumber(brawler.character, PRESENTATION_BUILD.columns[context]) * PRESENTATION_BUILD.percent;
  const scale = value > 0 ? value : PRESENTATION_BUILD.defaultScale;
  let x = 0, offset = 0;
  if (context === 'hero' || owner.character.AlwaysShowWithPet === 'true') {
    x = sourceNumber(brawler.character, 'HeroScreenXOffset');
    offset = sourceNumber(brawler.character, 'HeroScreenZOffset');
  }
  if (context === 'profile') {
    if (!owner.skin) throw new Error(`Native presentation skin is missing: ${owner.id}`);
    x += sourceNumber(brawler.character, 'BattleIntroXOffset') + sourceNumber(owner.skin, 'BattleIntroXOffset');
    offset += sourceNumber(brawler.character, 'BattleIntroZOffset') + sourceNumber(owner.skin, 'BattleIntroZOffset');
  }
  const vertical = context === 'profile' && owner.character.AlwaysShowWithPet !== 'true';
  const depthSign = PRESENTATION_BUILD.nativeRootReflectsY ? 1 : -1;
  return { scale, x: x * PRESENTATION_BUILD.percent, y: vertical ? offset * PRESENTATION_BUILD.percent : 0, z: vertical || !offset ? 0 : depthSign * offset * PRESENTATION_BUILD.percent };
}

export function presentationCamera(slot: PresentationSlot, width: number, height: number, camera = new PerspectiveCamera()) {
  if (![slot.x, slot.y, slot.width, slot.height, width, height].every(Number.isFinite) || slot.width <= 0 || slot.height <= 0 || width <= 0 || height <= 0) throw new Error('Native presentation viewport is invalid');
  camera.fov = PRESENTATION_BUILD.fov; camera.near = PRESENTATION_BUILD.near; camera.far = PRESENTATION_BUILD.far;
  camera.position.set(...PRESENTATION_BUILD.eye); camera.up.set(0, 1, 0); camera.lookAt(...PRESENTATION_BUILD.target);
  camera.setViewOffset(slot.width, slot.height, slot.width / 2 - slot.x, slot.height / 2 - slot.y, width, height);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return camera;
}
