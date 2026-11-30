export const SKIN_SOURCE_BUILD = Object.freeze({
  version: '70.647.1',
  fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
});

export const LOCAL_SKIN_UNLOCK_POLICY = Object.freeze({
  kind: 'all-catalogue-skins' as const,
  sourceBuild: SKIN_SOURCE_BUILD,
});
export type LocalSkinUnlockPolicy = typeof LOCAL_SKIN_UNLOCK_POLICY;

export interface SkinRow {
  name: string;
  isBaseSkin: boolean;
  conf: string;
  character: string;
  model: string;
  meshSelection: string | null;
  disabled: boolean;
  skinGroupId: string | null;
  masterSkin: string | null;
  progressionSkinBase: string | null;
  progressionSkinLevel: string | null;
  progressionSkinFinal: boolean;
  rarity: string | null;
  tid: string | null;
  obtainType: string | null;
  priceBling: string | null;
  priceGems: string | null;
  priceCoins: string | null;
  diffuseTexture: string | null;
  sourceModel: string;
}

export interface SkinCatalogue {
  build: { version: string; fingerprint: string; apkSha256: string };
  roster: Array<{
    id: string;
    character: string;
    baseSkin: string;
    baseSkinResolved: boolean;
    existingBrowserModel?: string | null;
    skins: SkinRow[];
  }>;
}

export interface ExplicitSkinPossession {
  sourceBuild: typeof SKIN_SOURCE_BUILD;
  ownedSkinNames: readonly string[];
}

export interface SkinPreferences {
  selectedSkinByBrawler: Readonly<Record<string, string>>;
  randomSkinByBrawler?: Readonly<Record<string, boolean>>;
  randomSkinExcludedByBrawler?: Readonly<Record<string, readonly string[]>>;
  [otherPreference: string]: unknown;
}

function matchesSkinSourceBuild(value: unknown): value is typeof SKIN_SOURCE_BUILD {
  return record(value) && Object.entries(SKIN_SOURCE_BUILD).every(([key, expected]) => value[key] === expected);
}

export function isLocalSkinUnlockPolicy(value: unknown): value is LocalSkinUnlockPolicy {
  return record(value) && value.kind === LOCAL_SKIN_UNLOCK_POLICY.kind && matchesSkinSourceBuild(value.sourceBuild);
}

function readPossession(value: unknown): ExplicitSkinPossession | undefined {
  if (!record(value) || !matchesSkinSourceBuild(value.sourceBuild) || !Array.isArray(value.ownedSkinNames)
    || value.ownedSkinNames.some(name => !nonEmptyString(name) || name.length > 200)
    || new Set(value.ownedSkinNames).size !== value.ownedSkinNames.length) return undefined;
  return { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [...value.ownedSkinNames] as string[] };
}

function readPreferences(value: unknown): SkinPreferences | undefined {
  if (!record(value) || !record(value.selectedSkinByBrawler)) return undefined;
  const selectedSkinByBrawler: Record<string, string> = {};
  for (const [id, name] of Object.entries(value.selectedSkinByBrawler)) {
    if (!/^[a-z0-9.]+$/.test(id) || !nonEmptyString(name) || name.length > 200) return undefined;
    selectedSkinByBrawler[id] = name;
  }
  const randomSkinByBrawler: Record<string, boolean> = {};
  if (record(value.randomSkinByBrawler)) for (const [id, enabled] of Object.entries(value.randomSkinByBrawler)) {
    if (/^[a-z0-9.]+$/.test(id) && typeof enabled === 'boolean') randomSkinByBrawler[id] = enabled;
  }
  const randomSkinExcludedByBrawler: Record<string, string[]> = {};
  if (record(value.randomSkinExcludedByBrawler)) for (const [id, names] of Object.entries(value.randomSkinExcludedByBrawler)) {
    if (/^[a-z0-9.]+$/.test(id) && Array.isArray(names) && names.every(name => nonEmptyString(name) && name.length <= 200))
      randomSkinExcludedByBrawler[id] = [...new Set(names)];
  }
  return { ...value, selectedSkinByBrawler,
    ...(value.randomSkinByBrawler === undefined ? {} : { randomSkinByBrawler }),
    ...(value.randomSkinExcludedByBrawler === undefined ? {} : { randomSkinExcludedByBrawler }) } as SkinPreferences;
}

export function readSkinProfile(value: unknown): {
  localSkinUnlockPolicy: LocalSkinUnlockPolicy;
  skinPossession?: ExplicitSkinPossession;
  skinPreferences?: SkinPreferences;
} {
  if (!record(value)) return { localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY };
  const possession = readPossession(value.skinPossession);
  const preferences = readPreferences(value.skinPreferences);
  return {
    localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY,
    ...(possession ? { skinPossession: possession } : {}),
    ...(preferences ? { skinPreferences: preferences } : {}),
  };
}

export interface SkinChoice extends SkinRow {
  owned: boolean;
  localUnlocked: boolean;
  selected: boolean;
  selectable: boolean;
  implicitClientBasePresentation: boolean;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function nonEmptyString(value: unknown): value is string { return typeof value === 'string' && value.length > 0; }
function nullableString(value: unknown): value is string | null { return value === null || typeof value === 'string'; }
function fail(message: string): never { throw new TypeError(`Invalid skin selector input: ${message}`); }

export function validateSkinCatalogue(value: unknown): asserts value is SkinCatalogue {
  if (!record(value) || !record(value.build) || value.build.version !== SKIN_SOURCE_BUILD.version ||
      value.build.fingerprint !== SKIN_SOURCE_BUILD.fingerprint || value.build.apkSha256 !== SKIN_SOURCE_BUILD.apkSha256) {
    fail('catalogue build does not match pinned 70.647.1 source');
  }
  if (!Array.isArray(value.roster) || value.roster.length === 0) fail('roster must be a non-empty array');
  const brawlerIds = new Set<string>();
  for (const brawler of value.roster) {
    if (!record(brawler) || !nonEmptyString(brawler.id) || !nonEmptyString(brawler.character) ||
        !nonEmptyString(brawler.baseSkin) || typeof brawler.baseSkinResolved !== 'boolean' || !Array.isArray(brawler.skins)) fail('malformed brawler row');
    if (brawlerIds.has(brawler.id)) fail(`duplicate brawler id ${brawler.id}`);
    brawlerIds.add(brawler.id);
    const skinNames = new Set<string>();
    let baseCount = 0;
    for (const skin of brawler.skins) {
      if (!record(skin) || !nonEmptyString(skin.name) || !nonEmptyString(skin.conf) || !nonEmptyString(skin.character) ||
          !nonEmptyString(skin.model) || !nonEmptyString(skin.sourceModel) || typeof skin.isBaseSkin !== 'boolean' ||
          typeof skin.disabled !== 'boolean' || typeof skin.progressionSkinFinal !== 'boolean' ||
          !nullableString(skin.meshSelection) || !nullableString(skin.skinGroupId) || !nullableString(skin.masterSkin) ||
          !nullableString(skin.progressionSkinBase) || !nullableString(skin.progressionSkinLevel) || !nullableString(skin.rarity) ||
          !nullableString(skin.tid) || !nullableString(skin.obtainType) || !nullableString(skin.priceBling) ||
          !nullableString(skin.priceGems) || !nullableString(skin.priceCoins) || !nullableString(skin.diffuseTexture)) fail(`malformed skin row for ${brawler.id}`);
      if (!skin.character.split(';').includes(brawler.character)) fail(`skin ${skin.name} is associated with the wrong brawler`);
      if (skinNames.has(skin.name)) fail(`duplicate skin identity ${skin.name} for ${brawler.id}`);
      skinNames.add(skin.name);
      if (skin.isBaseSkin) {
        baseCount++;
        if (skin.name !== brawler.baseSkin) fail(`base skin identity mismatch for ${brawler.id}`);
      }
    }
    if (brawler.baseSkinResolved && (baseCount !== 1 || !skinNames.has(brawler.baseSkin))) fail(`resolved base skin missing for ${brawler.id}`);
    if (!brawler.baseSkinResolved && baseCount !== 0) fail(`unresolved base skin has a base row for ${brawler.id}`);
  }
}

function validatePossession(catalogue: SkinCatalogue, input: unknown): Set<string> {
  if (!record(input) || !record(input.sourceBuild) ||
      input.sourceBuild.version !== SKIN_SOURCE_BUILD.version || input.sourceBuild.fingerprint !== SKIN_SOURCE_BUILD.fingerprint ||
      input.sourceBuild.apkSha256 !== SKIN_SOURCE_BUILD.apkSha256 || !Array.isArray(input.ownedSkinNames)) {
    fail('explicit possession and matching sourceBuild are required');
  }
  const known = new Set(catalogue.roster.flatMap(b => b.skins.map(s => s.name)));
  const owned = new Set<string>();
  for (const name of input.ownedSkinNames) {
    if (!nonEmptyString(name)) fail('ownedSkinNames must contain exact non-empty skin identities');
    if (!known.has(name)) fail(`unknown owned skin identity ${name}`);
    if (owned.has(name)) fail(`duplicate owned skin identity ${name}`);
    owned.add(name);
  }
  return owned;
}

function selectedMap(value: unknown): Record<string, string> {
  if (!record(value)) fail('selectedSkinByBrawler must be an object');
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [id, skin] of Object.entries(value)) {
    if (!nonEmptyString(id) || !nonEmptyString(skin)) fail('selectedSkinByBrawler contains a malformed entry');
    result[id] = skin;
  }
  return result;
}

function validateSelections(catalogue: SkinCatalogue, selections: Record<string, string>): void {
  for (const [brawlerId, skinName] of Object.entries(selections)) {
    const brawler = catalogue.roster.find(item => item.id === brawlerId);
    if (!brawler) fail(`selectedSkinByBrawler contains unknown brawler ${brawlerId}`);
    if (!brawler.skins.some(skin => skin.name === skinName)) fail(`selected skin ${skinName} does not belong to ${brawlerId}`);
  }
}

export function getSkinChoices(catalogueInput: unknown, brawlerId: string, possessionInput: unknown, preferencesInput: unknown,
  localUnlockPolicyInput?: unknown): SkinChoice[] {
  validateSkinCatalogue(catalogueInput);
  const catalogue = catalogueInput;
  const owned = validatePossession(catalogue, possessionInput);
  if (!nonEmptyString(brawlerId)) fail('brawler id is required');
  const brawler = catalogue.roster.find(item => item.id === brawlerId);
  if (!brawler) throw new RangeError(`Unknown brawler id: ${brawlerId}`);
  if (!record(preferencesInput)) fail('skin preferences are required');
  const selected = selectedMap(preferencesInput.selectedSkinByBrawler);
  validateSelections(catalogue, selected);
  if (localUnlockPolicyInput !== undefined && !isLocalSkinUnlockPolicy(localUnlockPolicyInput))
    fail('local unlock policy does not match the pinned source build');
  const localUnlock = localUnlockPolicyInput === undefined ? null : LOCAL_SKIN_UNLOCK_POLICY;
  const activeSkin = selected[brawlerId];
  return brawler.skins.map(skin => {
    const isOwned = owned.has(skin.name);
    const localUnlocked = !!localUnlock && !skin.disabled;
    return {
      ...skin,
      owned: isOwned,
      localUnlocked,
      selected: activeSkin === skin.name && !skin.disabled && (isOwned || localUnlocked),
      selectable: (isOwned || localUnlocked) && !skin.disabled,
      implicitClientBasePresentation: brawler.baseSkinResolved && skin.name === brawler.baseSkin,
    };
  });
}

export function selectOwnedSkin<T extends object>(
  profile: T,
  catalogueInput: unknown,
  possessionInput: unknown,
  brawlerId: string,
  skinName: string,
): T & { skinPreferences: SkinPreferences } {
  validateSkinCatalogue(catalogueInput);
  const catalogue = catalogueInput;
  const owned = validatePossession(catalogue, possessionInput);
  if (!record(profile)) fail('profile must be an object');
  if (!nonEmptyString(brawlerId) || !nonEmptyString(skinName)) fail('brawler and skin identities are required');
  const brawler = catalogue.roster.find(item => item.id === brawlerId);
  if (!brawler) throw new RangeError(`Unknown brawler id: ${brawlerId}`);
  const skin = brawler.skins.find(item => item.name === skinName);
  if (!skin) throw new RangeError(`Skin ${skinName} does not belong to brawler ${brawlerId}`);
  if (!owned.has(skinName)) throw new RangeError(`Skin ${skinName} is not explicitly owned`);
  if (skin.disabled) throw new RangeError(`Skin ${skinName} is disabled in the pinned source`);

  const current = profile.skinPreferences;
  let oldPreferences: Record<string, unknown> = {};
  let oldSelections: Record<string, string> = Object.create(null) as Record<string, string>;
  if (current !== undefined) {
    if (!record(current)) fail('existing skinPreferences must be an object');
    oldPreferences = current;
    if (current.selectedSkinByBrawler !== undefined) {
      oldSelections = selectedMap(current.selectedSkinByBrawler);
      validateSelections(catalogue, oldSelections);
    }
  }
  const nextPreferences: SkinPreferences = {
    ...oldPreferences,
    selectedSkinByBrawler: { ...oldSelections, [brawlerId]: skinName },
  };
  return { ...profile, skinPreferences: nextPreferences };
}

export function selectLocalSkin<T extends object>(
  profile: T,
  catalogueInput: unknown,
  localUnlockPolicyInput: unknown,
  brawlerId: string,
  skinName: string,
): T & { skinPreferences: SkinPreferences } {
  validateSkinCatalogue(catalogueInput);
  if (!isLocalSkinUnlockPolicy(localUnlockPolicyInput)) fail('local unlock policy does not match the pinned source build');
  const catalogue = catalogueInput;
  if (!record(profile)) fail('profile must be an object');
  if (!nonEmptyString(brawlerId) || !nonEmptyString(skinName)) fail('brawler and skin identities are required');
  const brawler = catalogue.roster.find(item => item.id === brawlerId);
  if (!brawler) throw new RangeError(`Unknown brawler id: ${brawlerId}`);
  const skin = brawler.skins.find(item => item.name === skinName);
  if (!skin) throw new RangeError(`Skin ${skinName} does not belong to brawler ${brawlerId}`);
  if (skin.disabled) throw new RangeError(`Skin ${skinName} is disabled in the pinned source`);

  const current = profile.skinPreferences;
  let oldPreferences: Record<string, unknown> = {};
  let oldSelections: Record<string, string> = Object.create(null) as Record<string, string>;
  if (current !== undefined) {
    if (!record(current)) fail('existing skinPreferences must be an object');
    oldPreferences = current;
    if (current.selectedSkinByBrawler !== undefined) {
      oldSelections = selectedMap(current.selectedSkinByBrawler);
      validateSelections(catalogue, oldSelections);
    }
  }
  const nextPreferences: SkinPreferences = {
    ...oldPreferences,
    selectedSkinByBrawler: { ...oldSelections, [brawlerId]: skinName },
  };
  return { ...profile, skinPreferences: nextPreferences };
}
