import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectorChoices, selectorPreferences, randomSkinPreferences, randomSkinEnabled, randomSkinPoolPreferences, randomSkinIncluded, drawRandomSkin } from '../../../src/platform/profile/skin-selector-account';
import { LOCAL_SKIN_UNLOCK_POLICY, SKIN_SOURCE_BUILD, type SkinCatalogue } from '../../../src/platform/profile/skin-profile';
import type { Profile } from '../../../src/platform/profile/profile';

const catalogue = JSON.parse(readFileSync(new URL('../../../public/assets/native/skin_catalogue/d6d79d0fb92448f9157475876dcd1802dcb2b0423582f4c33a5b6a166bf6a885.json', import.meta.url), 'utf8')) as SkinCatalogue;

test('Random Skin is per brawler, preserves manual equipment and draws only from included choices', () => {
  const profile = { localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
    skinPreferences: { selectedSkinByBrawler: { bull: 'BullGuyFootbull' } } } as unknown as Profile;
  const enabled = { ...profile, skinPreferences: randomSkinPreferences(profile, 'bull', true) };
  assert.equal(randomSkinEnabled(enabled, 'bull'), true);
  assert.equal(randomSkinEnabled(enabled, 'shelly'), false);
  assert.equal(enabled.skinPreferences.selectedSkinByBrawler.bull, 'BullGuyFootbull');
  const choices = selectorChoices(catalogue, enabled, 'bull').filter(row => row.canEquip);
  const base = choices[0].name;
  const excluded = { ...enabled, skinPreferences: randomSkinPoolPreferences(catalogue, enabled, 'bull', base) };
  assert.equal(randomSkinIncluded(excluded, 'bull', base), false);
  assert.notEqual(drawRandomSkin(catalogue, excluded, 'bull', 0), base);
  assert.equal(drawRandomSkin(catalogue, enabled, 'bull', 0), base);
  assert.equal(drawRandomSkin(catalogue, enabled, 'bull', .999999), choices.at(-1)!.name);
  assert.equal(profile.skinPreferences?.randomSkinByBrawler, undefined);
  assert.throws(() => drawRandomSkin(catalogue, enabled, 'bull', 1));
  assert.throws(() => randomSkinPoolPreferences(catalogue, enabled, 'bull', 'BanditGirlDefault'));
  const onlyBase = { ...enabled, skinPreferences: { ...enabled.skinPreferences,
    randomSkinExcludedByBrawler: { bull: choices.slice(1).map(row => row.name) } } };
  assert.throws(() => randomSkinPoolPreferences(catalogue, onlyBase, 'bull', base), /at least one/);
});
test('local selector unlocks every enabled pinned row without granting account inventory', () => {
  const profile = { localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
    skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] },
    skinPreferences: { selectedSkinByBrawler: {} } } as unknown as Profile;
  const choices = selectorChoices(catalogue, profile, 'bull');
  const base = choices.find(row => row.implicitClientBasePresentation)!;
  assert(base.active && base.canEquip && !base.owned);
  assert.equal(choices.length, catalogue.roster.find(row => row.id === 'bull')!.skins.filter(row => !row.disabled).length);
  assert.ok(choices.every(row => row.canEquip && row.localUnlocked && !row.owned));
  assert.equal(selectorPreferences(catalogue, profile, 'bull', 'BullGuyFootbull').selectedSkinByBrawler.bull, 'BullGuyFootbull');
});
test('all 1,283 enabled rows across the pinned roster are selectable under local policy', () => {
  const profile = { localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
    skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] },
    skinPreferences: { selectedSkinByBrawler: {} } } as unknown as Profile;
  const choices = catalogue.roster.flatMap(row => selectorChoices(catalogue, profile, row.id));
  assert.equal(choices.length, 1283);
  assert.ok(choices.every(row => row.canEquip && row.localUnlocked && !row.owned));
  assert.equal(profile.skinPossession?.ownedSkinNames.length, 0);
});
test('local skin choice persists as a preference and base reset leaves inventory unchanged', () => {
  const profile = { localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
    skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] },
    skinPreferences: { selectedSkinByBrawler: {} } } as unknown as Profile;
  const before = JSON.stringify(profile);
  const selected = selectorPreferences(catalogue, profile, 'bull', 'BullGuyFootbull');
  assert.equal(selected.selectedSkinByBrawler.bull, 'BullGuyFootbull');
  assert.equal(JSON.stringify(profile), before);
  const equipped = { ...profile, skinPreferences: selected };
  const bullSkin = selectorChoices(catalogue, equipped, 'bull').find(row => row.name === 'BullGuyFootbull')!;
  assert.equal(bullSkin.active, true);
  assert.equal(bullSkin.owned, false);
  assert.equal(bullSkin.localUnlocked, true);
  assert.deepEqual(equipped.skinPossession?.ownedSkinNames, []);
  const base = catalogue.roster.find(row => row.id === 'bull')!.baseSkin;
  assert.equal(selectorPreferences(catalogue, equipped, 'bull', base).selectedSkinByBrawler.bull, undefined);
  assert.equal(equipped.skinPreferences.selectedSkinByBrawler.bull, 'BullGuyFootbull');
});

test('Shelly Cyber skin uses its pinned catalogue identity and stays selected with an empty Android inventory', () => {
  const profile = { localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
    skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] },
    skinPreferences: { selectedSkinByBrawler: {} } } as unknown as Profile;
  const skin = catalogue.roster.find(row => row.id === 'shelly')!.skins.find(row => row.name === 'BanditGirlCybernoodles')!;
  assert.ok(skin);
  const selected = selectorPreferences(catalogue, profile, 'shelly', skin.name);
  const reloadedProfile = { ...profile, skinPreferences: { selectedSkinByBrawler: selected.selectedSkinByBrawler } };
  const choice = selectorChoices(catalogue, reloadedProfile, 'shelly').find(row => row.name === skin.name)!;
  assert.equal(choice.active, true);
  assert.equal(choice.canEquip, true);
  assert.equal(choice.owned, false);
  assert.deepEqual(reloadedProfile.skinPossession?.ownedSkinNames, []);
});
