import type { NativeData } from '../core/native';
import { loadVerifiedJson } from '../../platform/data/verified-json';
import { HERO_BACKGROUND_BUILD } from './hero-background-build';

interface HeroBackgroundCatalogue {
  apkSha256: string;
  campaignCsvSha256: string;
  campaigns: Record<string, { file: string; useSecondCampaign: boolean }>;
  skins: Record<string, { masterSkin: string; campaigns: string[] }>;
  graphs: Record<string, { path: string; sha256: string; sourceSha256: string; root: string }>;
}

export function heroBackgroundFile(catalogue: HeroBackgroundCatalogue, campaignNames: readonly string[]) {
  if (!campaignNames.length) return 'sc/ui.sc';
  let campaign = catalogue.campaigns[campaignNames[0]];
  if (!campaign) throw new Error('Unknown skin campaign');
  if (campaign.useSecondCampaign && campaignNames.length > 1) {
    campaign = catalogue.campaigns[campaignNames[1]];
    if (!campaign) throw new Error('Unknown secondary skin campaign');
  }
  return campaign.file || 'sc/ui.sc';
}

let catalogueRequest: Promise<HeroBackgroundCatalogue> | null = null;
export function heroSkinCampaigns(catalogue: HeroBackgroundCatalogue, skinName?: string): readonly string[] {
  if (!skinName) return [];
  const skin = catalogue.skins[skinName];
  if (!skin) throw new Error('Unknown hero skin');
  if (skin.campaigns.length || !skin.masterSkin) return skin.campaigns;
  const master = catalogue.skins[skin.masterSkin];
  if (!master) throw new Error('Unknown master skin');
  return master.campaigns;
}
export async function loadHeroBackground(skinName?: string) {
  catalogueRequest ??= loadVerifiedJson<HeroBackgroundCatalogue>(HERO_BACKGROUND_BUILD)
    .then(catalogue => {
      if (catalogue.apkSha256 !== HERO_BACKGROUND_BUILD.apkSha256) throw new Error('Hero background build changed');
      return catalogue;
    }).catch(error => { catalogueRequest = null; throw error; });
  const catalogue = await catalogueRequest;
  const source = catalogue.graphs[heroBackgroundFile(catalogue, heroSkinCampaigns(catalogue, skinName))];
  if (!source) throw new Error('This skin background has not been prepared');
  const data = await loadVerifiedJson<NativeData>(source);
  if (data.source.sourceSha256 !== source.sourceSha256 || data.source.unresolved.length
    || data.exports[source.root] === undefined) throw new Error('Hero background scene changed');
  return { data, root: source.root };
}
