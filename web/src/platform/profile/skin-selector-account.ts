import type { Profile } from './profile';
import { getSkinChoices, LOCAL_SKIN_UNLOCK_POLICY, selectLocalSkin, SKIN_SOURCE_BUILD, type SkinCatalogue, type SkinChoice } from './skin-profile';

export function randomSkinEnabled(profile: Pick<Profile, 'skinPreferences'>, brawlerId: string) {
  return profile.skinPreferences?.randomSkinByBrawler?.[brawlerId] === true;
}

export function randomSkinPreferences(profile: Pick<Profile, 'skinPreferences'>, brawlerId: string, enabled: boolean) {
  if (!/^[a-z0-9.]+$/.test(brawlerId) || typeof enabled !== 'boolean') throw new Error('Invalid random skin preference');
  return { ...profile.skinPreferences, selectedSkinByBrawler: { ...profile.skinPreferences?.selectedSkinByBrawler },
    randomSkinByBrawler: { ...profile.skinPreferences?.randomSkinByBrawler, [brawlerId]: enabled } };
}

export function randomSkinIncluded(profile: Pick<Profile, 'skinPreferences'>, brawlerId: string, name: string) {
  return !profile.skinPreferences?.randomSkinExcludedByBrawler?.[brawlerId]?.includes(name);
}

export function randomSkinPoolPreferences(catalogue: SkinCatalogue, profile: Profile, brawlerId: string, name: string) {
  const choices = selectorChoices(catalogue, profile, brawlerId).filter(row => row.canEquip);
  if (!choices.some(row => row.name === name)) throw new Error('Skin is not available for random selection');
  const excluded = new Set(profile.skinPreferences?.randomSkinExcludedByBrawler?.[brawlerId]);
  if (excluded.has(name)) excluded.delete(name); else excluded.add(name);
  if (choices.every(row => excluded.has(row.name))) throw new Error('Keep at least one skin in Random Skin');
  return { ...profile.skinPreferences, selectedSkinByBrawler: { ...profile.skinPreferences?.selectedSkinByBrawler },
    randomSkinExcludedByBrawler: { ...profile.skinPreferences?.randomSkinExcludedByBrawler, [brawlerId]: [...excluded] } };
}

export function drawRandomSkin(catalogue: SkinCatalogue, profile: Profile, brawlerId: string, random: number) {
  if (!Number.isFinite(random) || random < 0 || random >= 1) throw new Error('Invalid random skin draw');
  const pool = selectorChoices(catalogue, profile, brawlerId).filter(row => row.canEquip && randomSkinIncluded(profile, brawlerId, row.name));
  if (!pool.length) throw new Error('Random Skin pool is empty');
  return pool[Math.floor(random * pool.length)].name;
}

export interface SelectorChoice extends SkinChoice {
  active: boolean;
  canEquip: boolean;
}

export function selectorChoices(catalogue: SkinCatalogue, profile: Profile, brawlerId: string): SelectorChoice[] {
  const possession = profile.skinPossession ?? { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] };
  const preferences = profile.skinPreferences ?? { selectedSkinByBrawler: {} };
  const hasSelection = preferences.selectedSkinByBrawler[brawlerId] !== undefined;
  const localUnlockPolicy = profile.localSkinUnlockPolicy ?? LOCAL_SKIN_UNLOCK_POLICY;
  return getSkinChoices(catalogue, brawlerId, possession, preferences, localUnlockPolicy).filter(row => !row.disabled).map(row => ({
    ...row,
    active: hasSelection ? row.selected : row.implicitClientBasePresentation,
    canEquip: row.selectable || row.implicitClientBasePresentation,
  })).sort((a, b) => {
    const priority = (row: SelectorChoice) => row.isBaseSkin ? 0 : row.canEquip ? 1 : 2;
    return priority(a) - priority(b);
  });
}

export function selectorPreferences(catalogue: SkinCatalogue, profile: Profile, brawlerId: string, skinName: string) {
  const choice = selectorChoices(catalogue, profile, brawlerId).find(row => row.name === skinName);
  if (!choice?.canEquip) throw new Error('This skin is not available in the local account');
  if (choice.implicitClientBasePresentation) {
    const selectedSkinByBrawler = { ...profile.skinPreferences?.selectedSkinByBrawler };
    delete selectedSkinByBrawler[brawlerId];
    return { ...profile.skinPreferences, selectedSkinByBrawler };
  }
  return selectLocalSkin(profile, catalogue, profile.localSkinUnlockPolicy ?? LOCAL_SKIN_UNLOCK_POLICY, brawlerId, skinName).skinPreferences;
}
