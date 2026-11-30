import { SKIN_SELECTOR_THUMBNAILS } from '../../render/actors/skin-selector-thumbnail-packages';
import { SKIN_SELECTOR_PORTRAIT_INDEX } from '../../render/actors/skin-selector-portrait-packages';

export const CATALOGUE_PORTRAIT_SOURCE = {
  apkSha256: '6979200a35cb1aafd34037553b5ea80cbb3648de8641c9f45f5bd2778be2ca88',
  version: '70.647.1',
  fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2',
  indexPath: SKIN_SELECTOR_THUMBNAILS.path,
  indexSha256: SKIN_SELECTOR_THUMBNAILS.sha256,
  sourceIndexSha256: SKIN_SELECTOR_PORTRAIT_INDEX.sha256,
  count: 1283,
} as const;

export interface CataloguePortraitPin {
  path: string;
  sha256: string;
  bytes: number;
  width: number;
  height: number;
  titleTid?: string;
}

export interface CataloguePortraitIndex {
  apkSha256: string;
  build: { version: string; fingerprint: string };
  sourceIndexSha256: string;
  portraits: Record<string, CataloguePortraitPin>;
}

export async function loadCataloguePortraitIndex(fetcher: typeof fetch = fetch): Promise<CataloguePortraitIndex> {
  const response = await fetcher(CATALOGUE_PORTRAIT_SOURCE.indexPath);
  if (!response.ok) throw new Error(`Catalogue portrait index unavailable (${response.status})`);
  const bytes = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  if (digest !== CATALOGUE_PORTRAIT_SOURCE.indexSha256) throw new Error('Catalogue portrait index hash mismatch');
  return JSON.parse(new TextDecoder().decode(bytes)) as CataloguePortraitIndex;
}

export interface CatalogueSkinMetadata {
  brawlerId?: string;
  rarity?: string;
  localizedTitle?: string;
  sourceCharacter?: string;
  nativeCatalogFields?: Readonly<Record<string, string>>;
}

export interface NativeSkinRow {
  Name: string;
  Conf: string;
  Disabled?: string;
  ObtainType?: string;
  PriceBling?: string;
  CanDropWithoutBlingPrice?: string;
  PriceGems?: string;
  DiscountPriceGems?: string;
  PriceCoins?: string;
  Rarity?: string;
  TID?: string;
  ShopTID?: string;
  DontSellInCatalog?: string;
  DisableCatalogRelease?: string;
  CatalogPreRequirementSkin?: string;
  CatalogNewDaysAdjustment?: string;
  NotInCatalogTID?: string;
  OdditiesShopAvailability?: string;
  NotSoldInVault?: string;
}

export interface NativeSkinConfRow { Name: string; Character: string }

export function joinNativeSkinData(
  skinsRows: readonly NativeSkinRow[],
  skinConfRows: readonly NativeSkinConfRow[],
  brawlerIdByCharacter: Readonly<Record<string, string>> = {},
  texts: Readonly<Record<string, string>> = {},
): Record<string, CatalogueSkinMetadata> {
  const confs = new Map(skinConfRows.map(row => [row.Name, row]));
  const output: Record<string, CatalogueSkinMetadata> = {};
  for (const skin of skinsRows) {
    if (!skin.Name || !skin.Conf || output[skin.Name]) continue;
    const conf = confs.get(skin.Conf);
    const localizedTitle = texts[skin.ShopTID ?? ''] || texts[skin.TID ?? ''];
    const nativeCatalogFields = Object.fromEntries([
      'Disabled', 'ObtainType', 'PriceBling', 'CanDropWithoutBlingPrice', 'PriceGems', 'DiscountPriceGems',
      'PriceCoins', 'Rarity', 'TID', 'ShopTID', 'DontSellInCatalog', 'DisableCatalogRelease',
      'CatalogPreRequirementSkin', 'CatalogNewDaysAdjustment', 'NotInCatalogTID', 'OdditiesShopAvailability', 'NotSoldInVault',
    ].map(key => [key, skin[key as keyof NativeSkinRow] ?? '']));
    output[skin.Name] = {
      ...(conf?.Character ? { sourceCharacter: conf.Character } : {}),
      ...(conf?.Character && brawlerIdByCharacter[conf.Character] ? { brawlerId: brawlerIdByCharacter[conf.Character] } : {}),
      ...(skin.Rarity ? { rarity: skin.Rarity } : {}),
      ...(localizedTitle ? { localizedTitle } : {}),
      nativeCatalogFields,
    };
  }
  return output;
}

export interface CataloguePortraitEntry {
  skinName: string;
  titleTid?: string;
  portrait: CataloguePortraitPin;
  metadata: CatalogueSkinMetadata;
  localUnlocked: true;
}

export function buildCataloguePortraitEntries(
  index: CataloguePortraitIndex,
  metadataBySkin: Readonly<Record<string, CatalogueSkinMetadata>> = {},
): CataloguePortraitEntry[] {
  if (index.apkSha256 !== CATALOGUE_PORTRAIT_SOURCE.apkSha256
    || index.build?.version !== CATALOGUE_PORTRAIT_SOURCE.version
    || index.build?.fingerprint !== CATALOGUE_PORTRAIT_SOURCE.fingerprint
    || index.sourceIndexSha256 !== CATALOGUE_PORTRAIT_SOURCE.sourceIndexSha256
    || !index.portraits || Object.keys(index.portraits).length !== CATALOGUE_PORTRAIT_SOURCE.count) {
    throw new Error('Catalogue portraits do not match the pinned APK/index source');
  }
  const entries = Object.entries(index.portraits).map(([skinName, portrait]) => {
    if (!skinName || !portrait.path.startsWith('/assets/native/skin_selector_thumbnails/')
      || !/^[a-f0-9]{64}$/.test(portrait.sha256) || !Number.isSafeInteger(portrait.bytes) || portrait.bytes <= 0
      || portrait.width !== 444 || portrait.height !== 409
      || portrait.titleTid !== undefined && !/^TID_[A-Z0-9_#&-]+$/.test(portrait.titleTid)) {
      throw new Error(`Catalogue portrait pin is malformed: ${skinName}`);
    }
    return { skinName, titleTid: portrait.titleTid, portrait, metadata: metadataBySkin[skinName] ?? {}, localUnlocked: true as const };
  });
  return entries.sort((a, b) => a.skinName.localeCompare(b.skinName));
}

export function filterCataloguePortraitEntries(
  entries: readonly CataloguePortraitEntry[],
  filter: { query?: string; brawlerId?: string; rarity?: string } = {},
): CataloguePortraitEntry[] {
  const query = filter.query?.trim().toLocaleLowerCase() ?? '';
  return entries.filter(entry => (!filter.brawlerId || entry.metadata.brawlerId === filter.brawlerId)
    && (!filter.rarity || entry.metadata.rarity === filter.rarity)
    && (!query || `${entry.skinName} ${entry.titleTid ?? ''} ${entry.metadata.localizedTitle ?? ''} ${entry.metadata.brawlerId ?? ''} ${entry.metadata.sourceCharacter ?? ''}`
      .toLocaleLowerCase().includes(query)));
}
