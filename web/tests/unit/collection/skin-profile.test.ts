import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LOCAL_SKIN_UNLOCK_POLICY, SKIN_SOURCE_BUILD, getSkinChoices, selectLocalSkin, selectOwnedSkin, validateSkinCatalogue, readSkinProfile } from '../../../src/platform/profile/skin-profile';
import type { ExplicitSkinPossession, SkinCatalogue } from '../../../src/platform/profile/skin-profile';

let catalogue: SkinCatalogue;
before(async () => { catalogue = JSON.parse(await readFile(resolve('../research/native/skin-selector-current/catalogue.json'), 'utf8')) as SkinCatalogue; });
const emptyPossession: ExplicitSkinPossession = { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] };
const possession = (...ownedSkinNames: string[]): ExplicitSkinPossession => ({ sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames });
const byId = (id: string) => catalogue.roster.find(row => row.id === id)!;

test('stored skin choices remain independent from explicit account inventory', () => {
  const value = { skinPossession: possession('BullGuyFootbull'), skinPreferences: { selectedSkinByBrawler: { bull: 'BullGuyFootbull' } } };
  const parsed = readSkinProfile(value);
  assert.deepEqual(parsed.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
  assert.deepEqual(parsed.skinPossession, value.skinPossession);
  assert.equal(parsed.skinPreferences?.selectedSkinByBrawler.bull, 'BullGuyFootbull');
  assert.notEqual(parsed.skinPossession?.ownedSkinNames, value.skinPossession.ownedSkinNames);
  assert.equal(readSkinProfile({}).localSkinUnlockPolicy.kind, 'all-catalogue-skins');
  assert.deepEqual(readSkinProfile({ ...value, skinPossession: possession() }).skinPreferences, value.skinPreferences);
  const staleInventory = readSkinProfile({ ...value, skinPossession: { ...value.skinPossession, sourceBuild: { ...SKIN_SOURCE_BUILD, version: '16.1' } } });
  assert.equal(staleInventory.skinPossession, undefined);
  assert.equal(staleInventory.skinPreferences?.selectedSkinByBrawler.bull, 'BullGuyFootbull');
  assert.deepEqual(readSkinProfile({ ...value, skinPreferences: { selectedSkinByBrawler: [] } }).skinPreferences, undefined);
});

test('pinned catalogue validates and retains source disabled/master/progression metadata', () => {
  validateSkinCatalogue(catalogue);
  const sourceSkin = catalogue.roster.flatMap(row => row.skins).find(row => row.masterSkin !== null || row.progressionSkinBase !== null || row.disabled)!;
  assert.ok(sourceSkin);
  const result = getSkinChoices(catalogue, catalogue.roster.find(row => row.skins.includes(sourceSkin))!.id, possession(sourceSkin.name), { selectedSkinByBrawler: {} });
  const adapted = result.find(row => row.name === sourceSkin.name)!;
  assert.equal(adapted.disabled, sourceSkin.disabled);
  assert.equal(adapted.masterSkin, sourceSkin.masterSkin);
  assert.equal(adapted.progressionSkinBase, sourceSkin.progressionSkinBase);
  assert.equal(adapted.progressionSkinLevel, sourceSkin.progressionSkinLevel);
  assert.equal(adapted.progressionSkinFinal, sourceSkin.progressionSkinFinal);
});

test('catalogue presence and implicit base presentation never create possession', () => {
  const brawler = byId('colt');
  const choices = getSkinChoices(catalogue, brawler.id, emptyPossession, { selectedSkinByBrawler: {} });
  assert.ok(choices.length > 1);
  const base = choices.find(row => row.name === brawler.baseSkin)!;
  assert.equal(base.implicitClientBasePresentation, true);
  assert.equal(base.owned, false);
  assert.equal(base.selectable, false);
  assert.equal(choices.some(row => row.owned), false);
});

test('browser-local unlock policy marks every enabled row selectable without changing possession', () => {
  const shelly = byId('shelly'), cyber = shelly.skins.find(row => row.name === 'BanditGirlCybernoodles')!;
  const result = getSkinChoices(catalogue, shelly.id, emptyPossession, { selectedSkinByBrawler: {} }, LOCAL_SKIN_UNLOCK_POLICY);
  const choice = result.find(row => row.name === cyber.name)!;
  assert.equal(choice.owned, false);
  assert.equal(choice.localUnlocked, true);
  assert.equal(choice.selectable, true);
  assert.equal(result.filter(row => row.selectable).length, shelly.skins.filter(row => !row.disabled).length);
  assert.equal(emptyPossession.ownedSkinNames.length, 0);
});

test('local skin selection accepts an unowned pinned row and preserves other account data', () => {
  const shelly = byId('shelly'), skin = shelly.skins.find(row => row.name === 'BanditGirlCybernoodles')!;
  const previousPreferences = { selectedSkinByBrawler: { colt: byId('colt').baseSkin }, uiDensity: 'compact' };
  const progression = { balances: { Coins: 15 } }, favorite = 'tara';
  const profile = { favorite, progression, skinPossession: possession(), skinPreferences: previousPreferences };
  const result = selectLocalSkin(profile, catalogue, LOCAL_SKIN_UNLOCK_POLICY, shelly.id, skin.name);
  assert.deepEqual(result.skinPossession, possession());
  assert.deepEqual(result.skinPreferences.selectedSkinByBrawler, { colt: byId('colt').baseSkin, shelly: skin.name });
  assert.equal(result.skinPreferences.uiDensity, 'compact');
  assert.equal(result.favorite, favorite);
  assert.equal(result.progression, progression);
  assert.deepEqual(profile.skinPossession, possession());
  assert.deepEqual(profile.skinPreferences, previousPreferences);
  assert.throws(() => selectLocalSkin(profile, catalogue, { ...LOCAL_SKIN_UNLOCK_POLICY, sourceBuild: { ...SKIN_SOURCE_BUILD, version: '16.1' } }, shelly.id, skin.name), /policy does not match/);
});

test('local unlock still rejects cross-brawler and source-disabled selections', () => {
  const shelly = byId('shelly'), skin = shelly.skins.find(row => row.name === 'BanditGirlCybernoodles')!;
  const profile = { skinPossession: possession(), skinPreferences: { selectedSkinByBrawler: {} } };
  assert.throws(() => selectLocalSkin(profile, catalogue, LOCAL_SKIN_UNLOCK_POLICY, 'bull', skin.name), /does not belong/);

  const disabledCatalogue = structuredClone(catalogue);
  disabledCatalogue.roster.find(row => row.id === 'shelly')!.skins.find(row => row.name === skin.name)!.disabled = true;
  const disabled = getSkinChoices(disabledCatalogue, 'shelly', possession(), { selectedSkinByBrawler: {} }, LOCAL_SKIN_UNLOCK_POLICY)
    .find(row => row.name === skin.name)!;
  assert.equal(disabled.localUnlocked, false);
  assert.equal(disabled.selectable, false);
  assert.throws(() => selectLocalSkin(profile, disabledCatalogue, LOCAL_SKIN_UNLOCK_POLICY, 'shelly', skin.name), /disabled/);

  const parsedWrongBrawler = readSkinProfile({ skinPreferences: { selectedSkinByBrawler: { bull: skin.name } } });
  assert.equal(parsedWrongBrawler.skinPreferences?.selectedSkinByBrawler.bull, skin.name,
    'structural profile migration keeps the choice until pinned catalogue validation is available');
  assert.throws(() => getSkinChoices(catalogue, 'bull', possession(), parsedWrongBrawler.skinPreferences!, LOCAL_SKIN_UNLOCK_POLICY), /does not belong/);
});

test('only explicitly owned, enabled rows are selectable; selection is per brawler', () => {
  const col = byId('colt'), shelly = byId('shelly');
  const colSkin = col.skins.find(row => !row.isBaseSkin && !row.disabled)!;
  const shellySkin = shelly.skins.find(row => !row.isBaseSkin && !row.disabled)!;
  const choices = getSkinChoices(catalogue, col.id, possession(colSkin.name, shellySkin.name), {
    selectedSkinByBrawler: { colt: colSkin.name, shelly: shellySkin.name },
  });
  assert.equal(choices.find(row => row.name === colSkin.name)?.selected, true);
  assert.equal(choices.find(row => row.name === shellySkin.name), undefined);
  assert.equal(choices.find(row => row.name === colSkin.name)?.selectable, true);
});

test('disabled possession remains visible as owned source data but cannot be selected', () => {
  const entry = catalogue.roster.flatMap(row => row.skins.map(skin => ({ brawler: row, skin }))).find(item => item.skin.disabled);
  if (!entry) return;
  const choices = getSkinChoices(catalogue, entry.brawler.id, possession(entry.skin.name), { selectedSkinByBrawler: {} });
  const disabled = choices.find(row => row.name === entry.skin.name)!;
  assert.equal(disabled.owned, true);
  assert.equal(disabled.disabled, true);
  assert.equal(disabled.selectable, false);
  assert.throws(() => selectOwnedSkin({}, catalogue, possession(entry.skin.name), entry.brawler.id, entry.skin.name), /disabled/);
});

test('transaction adds only skin preference and preserves account, progression, other preferences and favorite', () => {
  const brawler = byId('colt'), skin = brawler.skins.find(row => !row.isBaseSkin && !row.disabled)!;
  const progression = { trophies: 123, master: { rank: 7 } };
  const favorite = 'shelly';
  const previousPreferences = { selectedSkinByBrawler: { shelly: byId('shelly').baseSkin }, uiDensity: 'compact' };
  const profile = { name: 'test account', favorite, progression, trophies: { colt: 123 }, skinPreferences: previousPreferences };
  const result = selectOwnedSkin(profile, catalogue, possession(skin.name), brawler.id, skin.name);
  assert.notEqual(result, profile);
  assert.notEqual(result.skinPreferences, previousPreferences);
  assert.notEqual(result.skinPreferences.selectedSkinByBrawler, previousPreferences.selectedSkinByBrawler);
  assert.deepEqual(result.skinPreferences.selectedSkinByBrawler, { shelly: byId('shelly').baseSkin, colt: skin.name });
  assert.equal(result.skinPreferences.uiDensity, 'compact');
  assert.equal(result.favorite, favorite);
  assert.equal(result.progression, progression);
  assert.deepEqual(result.trophies, profile.trophies);
  assert.deepEqual(profile.skinPreferences, previousPreferences);
});

test('rejects unowned, cross-brawler, unknown and malformed inputs without returning a transaction', () => {
  const colt = byId('colt'), shelly = byId('shelly');
  const colVariant = colt.skins.find(row => !row.isBaseSkin && !row.disabled)!;
  const shellyVariant = shelly.skins.find(row => !row.isBaseSkin && !row.disabled)!;
  assert.throws(() => selectOwnedSkin({}, catalogue, emptyPossession, colt.id, colVariant.name), /not explicitly owned/);
  assert.throws(() => selectOwnedSkin({}, catalogue, possession(shellyVariant.name), colt.id, shellyVariant.name), /does not belong/);
  assert.throws(() => getSkinChoices(catalogue, colt.id, possession('made-up'), { selectedSkinByBrawler: {} }), /unknown owned/);
  assert.throws(() => getSkinChoices(catalogue, colt.id, { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [''] }, { selectedSkinByBrawler: {} }), /exact non-empty/);
  assert.throws(() => getSkinChoices(catalogue, colt.id, emptyPossession, {}), /selectedSkinByBrawler/);
  assert.throws(() => getSkinChoices({ ...catalogue, build: { ...catalogue.build, apkSha256: 'wrong' } }, colt.id, emptyPossession, { selectedSkinByBrawler: {} }), /build does not match/);
  assert.throws(() => getSkinChoices(catalogue, colt.id, { ownedSkinNames: [] }, { selectedSkinByBrawler: {} }), /explicit possession/);
});

test('invalid stored selections and malformed catalogue associations fail closed', () => {
  const colt = byId('colt');
  const variant = colt.skins.find(row => !row.isBaseSkin && !row.disabled)!;
  assert.throws(() => getSkinChoices(catalogue, colt.id, possession(variant.name), {
    selectedSkinByBrawler: { missing: variant.name },
  }), /unknown brawler/);
  assert.throws(() => getSkinChoices(catalogue, colt.id, possession(variant.name), {
    selectedSkinByBrawler: { colt: byId('shelly').baseSkin },
  }), /does not belong/);
  const invalid = structuredClone(catalogue);
  invalid.roster.find(row => row.id === colt.id)!.skins[0].character = 'UnknownCharacter';
  assert.throws(() => validateSkinCatalogue(invalid), /wrong brawler/);
  assert.throws(() => getSkinChoices(catalogue, colt.id, possession(variant.name, variant.name), {
    selectedSkinByBrawler: {},
  }), /duplicate owned/);
});
