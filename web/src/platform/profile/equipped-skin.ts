import { loadVerifiedJson } from '../data/verified-json';
import type { Profile } from './profile';
import { getSkinChoices, LOCAL_SKIN_UNLOCK_POLICY, SKIN_SOURCE_BUILD, validateSkinCatalogue, type SkinCatalogue } from './skin-profile';
import { SKIN_ACTOR_PACKAGES, type SupportedSkinActor } from '../../render/actors/skin-actor-packages';

const CATALOGUE = {
  path: '/assets/native/skin_catalogue/d6d79d0fb92448f9157475876dcd1802dcb2b0423582f4c33a5b6a166bf6a885.json',
  sha256: 'd6d79d0fb92448f9157475876dcd1802dcb2b0423582f4c33a5b6a166bf6a885',
};
let pending: Promise<SkinCatalogue> | null = null;
export function loadSkinCatalogue() {
  if (!pending) pending = loadVerifiedJson<SkinCatalogue>(CATALOGUE).then(value => { validateSkinCatalogue(value); return value; }).catch(error => { pending = null; throw error; });
  return pending;
}

export async function equippedSkin(profile: Pick<Profile, 'localSkinUnlockPolicy' | 'skinPossession' | 'skinPreferences'>, brawlerId: string): Promise<SupportedSkinActor | null> {
  const selected = profile.skinPreferences?.selectedSkinByBrawler[brawlerId];
  if (!selected) return null;
  const catalogue = await loadSkinCatalogue();
  const possession = profile.skinPossession ?? { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] };
  const preferences = profile.skinPreferences ?? { selectedSkinByBrawler: {} };
  const choice = getSkinChoices(catalogue, brawlerId, possession, preferences,
    profile.localSkinUnlockPolicy ?? LOCAL_SKIN_UNLOCK_POLICY).find(choice => choice.name === selected);
  if (!choice?.selected || !choice.selectable) throw new Error('Equipped skin is not available in the supplied account inventory');
  if (choice.isBaseSkin) return null;
  if (!Object.hasOwn(SKIN_ACTOR_PACKAGES, selected) || SKIN_ACTOR_PACKAGES[selected as SupportedSkinActor].brawlerId !== brawlerId)
    throw new Error('The equipped skin artwork has not been published yet');
  return selected as SupportedSkinActor;
}
