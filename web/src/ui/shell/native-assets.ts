import { NativeUI, type NativeData, type NativeState } from '../core/native';
import { decodeHeroSkinTitle } from '../collection/hero-skin-title';
import { HERO_RIGHT_HUD_BUILD } from '../collection/hero-right-hud-build';
import { INBOX_SCENE } from '../social/inbox-render';
import { BrawlerInfo, type BrawlerInfoData } from '../collection/brawler-info';
import type { GameData, Row } from '../../game/core/types';
import type { BattlelogData } from '../profile/native-battlelog';
import { TROPHY_BUILD, validateTrophyWorld, type TrophyWorldData } from '../progression/trophy-world-data';
import { SHOP_PASS_BANNER_BUILD, ShopBindings, validateShopPassBanner, type ShopData } from '../shop/shop-config';
import { SHOP_TAB_BUTTON_PACKAGES, loadShopTabButtonData, type ShopTabButtonConfigId } from '../shop/shop-tab-button-packages';
import { SHOP_DATA_BUILD } from '../shop/shop-data-build';
import { validateQuests, type QuestsData } from '../progression/native-quests';
import { validateRewardPresentation, validateDoublerPresentation, type RewardPresentationData } from '../progression/native-rewards';
import type { StarrDropLibrary } from '../../render/actors/starr-drop';
import type { StarrOpeningAssets } from '../progression/native-starr-opening';
import { validateStarrOpening, type StarrOpeningData } from '../progression/starr-opening-controller';
import { CombatControlLibrary } from '../combat/native-combat-controls';
import { FighterLabelLibrary } from '../combat/native-fighter-labels';
import { CombatHudLibrary } from '../combat/native-combat-hud';
import { CombatIntroLibrary } from '../combat/native-combat-intro';
import { validateClub } from '../social/native-club';
import { CLUB_SELECTOR_SOURCE, validateClubSelectors, type ClubSelectorAssets, type ClubSelectorData } from '../social/native-club-selectors';
import { nativeViewport } from '../core/native-viewport';
import { BUFFIES_BUILD, validateBuffies, type BuffiesAssets, type BuffiesData } from '../progression/buffies-data';
import { validateBuffiesDeliveryCatalogue, type BuffiesDeliveryCatalogue } from '../../platform/progression/buffies-delivery';
import type { BuffiesActorLibrary } from '../../render/actors/buffies-actors';
import { CLAW_PRESENTATION_BUILD, CLAW_TEXT_BUILD, ClawPresentation, type ClawPresentationData, type ClawTextData } from '../progression/claw-presentation';
import { prepareRecruitRoadArtwork, RECRUIT_ROAD_BUILD, validateRecruitRoad, type RecruitRoadAssets, type RecruitRoadData } from '../progression/recruit-road-data';
import { loadVerifiedJson } from '../../platform/data/verified-json';
import { prepareHomeTrophyRewardCatalogue, type HomeTrophyRewardCatalogue } from '../lobby/home-trophy-reward-selection';
import { HOME_RESOURCE_BUILD, validateHomeResourceGraph } from '../lobby/home-resource-popover';
import { LOBBY_FEED_BUILD, validateLobbyFeedGraph } from '../lobby/native-lobby-feeds';
import { PASS_INFORMATION_GRAPH } from '../progression/native-pass-information';
import { PASS_SCREEN_BUILD, preparePassScreenArtwork, validatePassScreen } from '../progression/native-pass-screen';
import { RECORDS_BUILD, validateRecords, type RecordsAssets, type RecordsData } from '../progression/native-records';
import { FRIENDLY_BUILD, validateFriendlyGraph } from '../social/native-friendly';
import { mapMakerGame, type MapMakerCatalogue } from '../../platform/mapmaker/mapmaker';
import { MAPMAKER_BUILD } from '../mapmaker/mapmaker-build';
import { MAPMAKER_BANNER_BUILD } from '../mapmaker/mapmaker-banner-build';
import { MODE_SELECTOR_BUILD } from '../lobby/mode-selector-build';
import { MODE_ROOM_ICONS_BUILD } from '../lobby/mode-room-icons-build';
import { LEADERBOARDS_BUILD } from '../social/leaderboards-build';
import { UI_CORRECTIONS_BUILD } from '../lobby/ui-corrections-build';
import { EVENT_MAP_BUILD } from '../lobby/event-map-build';
import { MAPMAKER_SPECIAL_BUILD } from '../mapmaker/mapmaker-special-build';
import { specialRenderModels } from '../../platform/mapmaker/mapmaker-special-tiles';
import { RANKED_TRACK_ROOTS } from '../lobby/ranked-track';
import { CURRENT_COLLECTION_SORT_BUILD } from '../collection/current-collection-sort-build';
import { MAPMAKER_MODIFIERS_BUILD } from '../mapmaker/mapmaker-modifiers-build';
import { MAPMAKER_MODIFIER_ROWS } from '../../platform/mapmaker/mapmaker-modifier-catalogue';
import { MAIN_UI_PARTITION_BUILD } from './main-ui-partition-build';
import { ensureCombatData } from '../../platform/data/game-data';
import { loadShopThemeBackground } from '../shop/shop-background';
import { LOBBY_BACKGROUNDS, loadLobbyBackground, lobbyBackgroundLoops, lobbyBackgroundHidden, type LobbyTheme } from '../lobby/lobby-background';
import { loadProfileBackground } from '../profile/profile-background';
import { PASS_REWARD_BUILD } from '../progression/pass-reward-build';
import { CATALOGUE_CARD_BUILD } from '../shop/catalogue-card-build';
import { LOBBY_COMPONENT_BUILD } from '../lobby/lobby-component-build';
import { SOCIAL_SOURCE_BUILD } from '../social/social-source-build';
import { loadThemedLoading, type ThemedLoadingAssets } from '../loading/themed-loading';
import { ProfileBadges } from '../profile/profile-badges';

type MainUiPackage = keyof typeof MAIN_UI_PARTITION_BUILD.packages;
async function loadMainUi(name: MainUiPackage) {
  const source = MAIN_UI_PARTITION_BUILD.packages[name];
  const graph = await loadVerifiedJson<import('../core/native').NativeData>(source);
  if (graph.source.sourceSha256 !== MAIN_UI_PARTITION_BUILD.source.sceneSha256 || graph.source.unresolved.length
    || Object.keys(graph.exports).length !== source.roots.length || source.roots.some(root => graph.exports[root] === undefined))
    throw new Error(`Main interface source changed: ${name}`);
  return new NativeUI(graph);
}

export interface BrawlerEmblem { path: string; offset: [number, number]; size: [number, number]; export: string }
export interface MapMakerAssets { native: NativeUI; banners: NativeUI; catalogue: MapMakerCatalogue; game: GameData; materials: { path: string; sha256: string } }
export type BrawlerEmblems = Record<string, { emblem: BrawlerEmblem; reward: Row; rewardIconAvailable: boolean }>;
export interface ProfileData {
  build: { sha: string };
  avatar: BrawlerEmblem;
  prestigeList: { int: { column_count: number; row_count: number }; float: { column_width: number; row_height: number; emblem_width: number; emblem_height: number }; vector2: { offset: [number, number] } };
}

const PROFILE_BUILD = { sourceSha256: '5b63f69318753578672bf4c64950fab2cb9821762decd71fbceb474ffe9026b1' } as const;
const SHOP_BUILD = { shop: '32cfc8ddf13b032c259267edaf6bfa81c18d7efd0f7b8cadf1005a4ae05d4b41', icons: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812', oddities: '8e3f5d8656f188134349542cdad01b5dfbd66b5316da99aedfd378482b146c18' } as const;
const BUFFIES_DELIVERY_SOURCE = { path: '/assets/native/buffies/delivery.json', sha256: '4defddc0b83dccb024bee0003713f76b114015867985398eadc9a3b4332c9682' } as const;
export function viewport() {
  return nativeViewport(Math.max(1, innerWidth), Math.max(1, innerHeight));
}

export class NativeAssets {
  private readonly equippedSkinTitles = new Map<string, string>();
  setEquippedSkinTitle(brawlerId: string, tid?: string) {
    if (tid && !this.texts[tid]) throw new Error(`Native equipped skin title is missing: ${tid}`);
    if (tid) this.equippedSkinTitles.set(brawlerId, tid); else this.equippedSkinTitles.delete(brawlerId);
  }
  equippedSkinTitle(brawlerId: string) {
    const tid = this.equippedSkinTitles.get(brawlerId);
    return tid ? decodeHeroSkinTitle(this.texts[tid]) : undefined;
  }
  private readonly mainScenes = new Map<MainUiPackage, NativeUI>();
  private readonly mainSceneRequests = new Map<MainUiPackage, Promise<NativeUI>>();
  private mainScene(name: MainUiPackage) {
    if (MAIN_UI_PARTITION_BUILD.packages[name].roots.every(root => this.ui.data.exports[root] !== undefined)) return this.ui;
    return this.mainScenes.get(name) ?? null;
  }
  private requireMainScene(name: MainUiPackage) {
    const scene = this.mainScene(name);
    if (!scene) throw new Error(`Interface scene has not been prepared: ${name}`);
    return scene;
  }
  private async ensureMainScene(name: MainUiPackage) {
    const loaded = this.mainScene(name);
    if (loaded) return loaded;
    let request = this.mainSceneRequests.get(name);
    if (!request) {
      request = loadMainUi(name).then(scene => { this.mainScenes.set(name, scene); return scene; })
        .catch(error => { this.mainSceneRequests.delete(name); throw error; });
      this.mainSceneRequests.set(name, request);
    }
    return request;
  }
  get heroUI() { return this.requireMainScene('brawler-detail-route-ui'); }
  private heroRightScene: NativeUI | null = null;
  private heroRightRequest: Promise<NativeUI> | null = null;
  get heroRightUI() {
    if (!this.heroRightScene) throw new Error('Hero right HUD has not been prepared');
    return this.heroRightScene;
  }
  private async ensureHeroRight() {
    if (this.heroRightScene) return this.heroRightScene;
    if (!this.heroRightRequest) this.heroRightRequest = loadVerifiedJson<import('../core/native').NativeData>(HERO_RIGHT_HUD_BUILD.graph).then(graph => {
      if (graph.source.sourceSha256 !== HERO_RIGHT_HUD_BUILD.sourceSha256 || graph.source.unresolved.length
        || Object.keys(graph.exports).length !== 1 || graph.exports[HERO_RIGHT_HUD_BUILD.root] !== HERO_RIGHT_HUD_BUILD.rootId)
        throw new Error('Hero right HUD source changed');
      return this.heroRightScene = new NativeUI(graph);
    }).catch(error => { this.heroRightRequest = null; throw error; });
    return this.heroRightRequest;
  }
  get settingsUI() { return this.requireMainScene('settings-route-ui'); }
  get shopBackgroundUI() { return this.requireMainScene('shop-route-ui'); }
  async ensureSettings() { return this.ensureMainScene('settings-route-ui'); }
  collectionSort: NativeUI | null = null;
  private collectionSortRequest: Promise<NativeUI> | null = null;
  async ensureCollectionSort() {
    if (this.collectionSort) return this.collectionSort;
    if (!this.collectionSortRequest) this.collectionSortRequest = loadVerifiedJson<import('../core/native').NativeData>(CURRENT_COLLECTION_SORT_BUILD.graph).then(async graph => {
      if (graph.source.sourceSha256 !== CURRENT_COLLECTION_SORT_BUILD.sourceSha256 || graph.source.unresolved.length) throw new Error('Collection sorting belongs to another source build');
      for (const [name, id] of Object.entries(CURRENT_COLLECTION_SORT_BUILD.roots)) if (graph.exports[name] !== id) throw new Error(`Collection sort root changed: ${name}`);
      const native = new NativeUI(graph); await prepareRecruitRoadArtwork(native);
      return this.collectionSort = native;
    }).catch(error => { this.collectionSortRequest = null; throw error; });
    return this.collectionSortRequest;
  }
  rankedTrack: NativeUI | null = null;
  private rankedTrackRequest: Promise<NativeUI> | null = null;
  private rankedTrackIdentity: string | null = null;
  async ensureRankedTrack(graphSource: { readonly path: string; readonly sha256: string }) {
    const identity = `${graphSource.path}:${graphSource.sha256}`;
    if (this.rankedTrackIdentity && identity !== this.rankedTrackIdentity) throw new Error('Ranked asset identity changed');
    this.rankedTrackIdentity = identity;
    if (this.rankedTrack) return this.rankedTrack;
    if (!this.rankedTrackRequest) this.rankedTrackRequest = loadVerifiedJson<import('../core/native').NativeData>(graphSource).then(async graph => {
      if (graph.source.sourceSha256 !== this.ui.data.source.sourceSha256 || graph.source.unresolved.length) throw new Error('Ranked belongs to another source build');
      for (const [name, id] of Object.entries(RANKED_TRACK_ROOTS)) if (graph.exports[name] !== id) throw new Error(`Ranked source root changed: ${name}`);
      const native = new NativeUI(graph);
      return this.rankedTrack = native;
    }).catch(error => { this.rankedTrackRequest = null; throw error; });
    return this.rankedTrackRequest;
  }
  lobbyComponents: NativeUI | null = null;
  private lobbyComponentsRequest: Promise<NativeUI> | null = null;
  async ensureLobbyComponents() {
    if (this.lobbyComponents) return this.lobbyComponents;
    if (!this.lobbyComponentsRequest) this.lobbyComponentsRequest = loadVerifiedJson<NativeData>(LOBBY_COMPONENT_BUILD).then(graph => {
      if (graph.source.sourceSha256 !== LOBBY_COMPONENT_BUILD.sourceSha256 || graph.source.unresolved.length) throw new Error('Lobby component source changed');
      return this.lobbyComponents = new NativeUI(graph);
    }).catch(error => { this.lobbyComponentsRequest = null; throw error; });
    return this.lobbyComponentsRequest;
  }
  brawlerSelector: NativeUI | null = null;
  get collection(): NativeUI {
    if (!this.brawlerSelector) throw new Error('Collection resources are not prepared');
    return this.brawlerSelector;
  }
  homeTrophyRewardCatalogue: HomeTrophyRewardCatalogue | null = null;
  private homeTrophyRewardDataRequest: Promise<HomeTrophyRewardCatalogue> | null = null;
  private homeTrophyRewardDataIdentity: string | null = null;
  async ensureHomeTrophyRewardCatalogue(source: { path: string; sha256: string }) {
    const identity = `${source.path}:${source.sha256}`;
    if (this.homeTrophyRewardDataIdentity && this.homeTrophyRewardDataIdentity !== identity) throw new Error('Home trophy reward catalogue identity changed');
    this.homeTrophyRewardDataIdentity = identity;
    if (this.homeTrophyRewardCatalogue) return this.homeTrophyRewardCatalogue;
    if (!this.homeTrophyRewardDataRequest) this.homeTrophyRewardDataRequest = loadVerifiedJson<unknown>(source).then(data => {
      return this.homeTrophyRewardCatalogue = prepareHomeTrophyRewardCatalogue(data);
    }).catch(error => { this.homeTrophyRewardDataRequest = null; throw error; });
    return this.homeTrophyRewardDataRequest;
  }
  private readonly homeTrophyRewardScenes = new Map<string, NativeUI>();
  private readonly homeTrophyRewardRequests = new Map<string, Promise<NativeUI>>();
  private readonly homeTrophyRewardIdentities = new Map<string, string>();
  homeTrophyReward(name: string): NativeUI | null { return this.homeTrophyRewardScenes.get(name) ?? null; }
  async ensureHomeTrophyReward(name: string, id: number, graphSource: { path: string; sha256: string }) {
    const identity = `${id}:${graphSource.path}:${graphSource.sha256}`;
    const previous = this.homeTrophyRewardIdentities.get(name);
    if (previous && previous !== identity) throw new Error('Home trophy reward asset identity changed');
    this.homeTrophyRewardIdentities.set(name, identity);
    const existing = this.homeTrophyRewardScenes.get(name);
    if (existing) return existing;
    let request = this.homeTrophyRewardRequests.get(name);
    if (!request) {
      request = loadVerifiedJson<import('../core/native').NativeData>(graphSource).then(async graph => {
        if (graph.source.sourceSha256 !== this.ui.data.source.sourceSha256 || graph.source.unresolved.length
          || Object.keys(graph.exports).length !== 1 || graph.exports[name] !== id) throw new Error('Home trophy reward source changed');
        const native = new NativeUI(graph);
        await prepareRecruitRoadArtwork(native);
        this.homeTrophyRewardScenes.set(name, native);
        return native;
      }).catch(error => { this.homeTrophyRewardRequests.delete(name); throw error; });
      this.homeTrophyRewardRequests.set(name, request);
    }
    return request;
  }
  private brawlerSelectorRequest: Promise<NativeUI> | null = null;
  private brawlerSelectorIdentity: string | null = null;
  async ensureBrawlerSelector(build: { sourceSha256: string; graph: { path: string; sha256: string }; roots: Record<string, number> }) {
    const identity = `${build.graph.path}:${build.graph.sha256}`;
    if (this.brawlerSelectorIdentity && this.brawlerSelectorIdentity !== identity) throw new Error('Brawler selector asset identity changed');
    this.brawlerSelectorIdentity = identity;
    if (this.brawlerSelector) return this.brawlerSelector;
    if (!this.brawlerSelectorRequest) this.brawlerSelectorRequest = loadVerifiedJson<import('../core/native').NativeData>(build.graph).then(async graph => {
      if (graph.source.sourceSha256 !== build.sourceSha256 || graph.source.unresolved.length) throw new Error('Brawler selector belongs to another source build');
      for (const [name, id] of Object.entries(build.roots)) if (graph.exports[name] !== id) throw new Error(`Brawler selector source root changed: ${name}`);
      const native = new NativeUI(graph);
      await prepareRecruitRoadArtwork(native);
      return this.brawlerSelector = native;
    }).catch(error => { this.brawlerSelectorRequest = null; throw error; });
    return this.brawlerSelectorRequest;
  }
  modeSelector: NativeUI | null = null;
  modeSelectorBanners: NativeUI | null = null;
  modeRoomIcons: NativeUI | null = null;
  events: NativeUI | null = null;
  private eventsRequest: Promise<NativeUI> | null = null;
  async ensureEvents() {
    if (this.events) return this.events;
    if (!this.eventsRequest) this.eventsRequest = NativeUI.load('events').then(native => {
      if (native.data.source.sourceSha256 !== MAPMAKER_BANNER_BUILD.sourceSHA || native.data.source.unresolved.length) throw new Error('Event banners belong to another source build');
      return this.events = native;
    }).catch(error => { this.eventsRequest = null; throw error; });
    return this.eventsRequest;
  }
  private modeSelectorRequest: Promise<NativeUI> | null = null;
  async ensureModeSelector() {
    if (this.modeSelector) return this.modeSelector;
    if (!this.modeSelectorRequest) this.modeSelectorRequest = Promise.all([
      loadVerifiedJson<import('../core/native').NativeData>(MODE_SELECTOR_BUILD.graph),
      loadVerifiedJson<import('../core/native').NativeData>(MAPMAKER_BANNER_BUILD.graph),
      loadVerifiedJson<import('../core/native').NativeData>(MODE_ROOM_ICONS_BUILD.graph),
      this.ensureBattlelog(),
    ]).then(async ([graph, banners, icons]) => {
      if (graph.source.sourceSha256 !== MODE_SELECTOR_BUILD.sourceSha256 || graph.source.unresolved.length) throw new Error('Mode selector belongs to another source build');
      for (const [name, id] of Object.entries(MODE_SELECTOR_BUILD.roots)) if (graph.exports[name] !== id) throw new Error(`Mode selector source root changed: ${name}`);
      if (banners.source.sourceSha256 !== MAPMAKER_BANNER_BUILD.sourceSHA || banners.source.unresolved.length) throw new Error('Mode banners belong to another source build');
      for (const [name, id] of Object.entries(MAPMAKER_BANNER_BUILD.roots)) if (banners.exports[name] !== id) throw new Error(`Mode banner source root changed: ${name}`);
      if (icons.source.sourceSha256 !== MODE_ROOM_ICONS_BUILD.sourceSha256 || icons.source.unresolved.length) throw new Error('Mode room icons belong to another source build');
      for (const [name, root] of Object.entries(MODE_ROOM_ICONS_BUILD.roots)) if (icons.exports[name] !== root.id) throw new Error(`Mode room icon changed: ${name}`);
      const native = new NativeUI(graph), bannerNative = new NativeUI(banners), roomIcons = new NativeUI(icons);
      const needsEventFallback = this.game.maps.some(map => {
        const theme = this.game.themes.find(theme => theme.source.Name === map.LocationTheme);
        return theme && bannerNative.data.exports[theme.source.BannerExportName] === undefined;
      });
      if (needsEventFallback) await this.ensureEvents();
      await Promise.all([prepareRecruitRoadArtwork(native), prepareRecruitRoadArtwork(bannerNative), prepareRecruitRoadArtwork(roomIcons), prepareRecruitRoadArtwork(this.battlelog!)]);
      this.modeSelectorBanners = bannerNative;
      this.modeRoomIcons = roomIcons;
      return this.modeSelector = native;
    }).catch(error => { this.modeSelectorRequest = null; throw error; });
    return this.modeSelectorRequest;
  }
  inbox: NativeUI | null = null;
  private inboxRequest: Promise<NativeUI> | null = null;
  private inboxIdentity: string | null = null;
  async ensureInbox(graphSource: { readonly path: string; readonly sha256: string }) {
    const identity = `${graphSource.path}:${graphSource.sha256}`;
    if (this.inboxIdentity && this.inboxIdentity !== identity) throw new Error('Inbox asset identity changed');
    if (this.inbox) return this.inbox;
    this.inboxIdentity = identity;
    if (!this.inboxRequest) this.inboxRequest = loadVerifiedJson<import('../core/native').NativeData>(graphSource).then(async graph => {
      if (graph.source.sourceSha256 !== INBOX_SCENE.sourceSha256 || graph.source.unresolved.length) throw new Error('Inbox belongs to a different source build');
      for (const [name, id] of Object.entries(INBOX_SCENE.roots)) if (graph.exports[name] !== id) throw new Error(`Inbox source root changed: ${name}`);
      const native = new NativeUI(graph);
      await prepareRecruitRoadArtwork(native);
      return this.inbox = native;
    }).catch(error => { this.inboxRequest = null; throw error; });
    return this.inboxRequest;
  }
  leaderboards: NativeUI | null = null;
  interfaceCorrections: NativeUI | null = null;
  eventMapTiles: NativeUI | null = null;
  private interfaceCorrectionsRequest: Promise<NativeUI> | null = null;
  private eventMapTilesRequest: Promise<NativeUI> | null = null;
  async ensureInterfaceCorrections() {
    if (!this.interfaceCorrectionsRequest) this.interfaceCorrectionsRequest = loadVerifiedJson<NativeData>(UI_CORRECTIONS_BUILD).then(async ui => {
      if (ui.source.sourceSha256 !== UI_CORRECTIONS_BUILD.sourceSha256 || ui.source.unresolved.length
        || Object.entries(UI_CORRECTIONS_BUILD.roots).some(([name, id]) => ui.exports[name] !== id)) throw new Error('Native interface correction source changed');
      const native = new NativeUI(ui);
      await prepareRecruitRoadArtwork(native);
      return this.interfaceCorrections = native;
    }).catch(error => { this.interfaceCorrectionsRequest = null; throw error; });
    return this.interfaceCorrectionsRequest;
  }
  async ensureEventMapTiles() {
    if (!this.eventMapTilesRequest) this.eventMapTilesRequest = loadVerifiedJson<NativeData>(EVENT_MAP_BUILD).then(async graph => {
      if (graph.source.sourceSha256 !== EVENT_MAP_BUILD.sourceSha256 || graph.source.unresolved.length
        || Object.entries(EVENT_MAP_BUILD.roots).some(([name, id]) => graph.exports[name] !== id)) throw new Error('Event map preview source changed');
      const native = new NativeUI(graph);
      await prepareRecruitRoadArtwork(native);
      return this.eventMapTiles = native;
    }).catch(error => { this.eventMapTilesRequest = null; throw error; });
    return this.eventMapTilesRequest;
  }
  private leaderboardsRequest: Promise<NativeUI> | null = null;
  async ensureLeaderboards() {
    await Promise.all([this.ensureInterfaceCorrections(), this.ensureBattlelog()]);
    await this.ensureSocialRows();
    if (this.leaderboards) return this.leaderboards;
    if (!this.leaderboardsRequest) this.leaderboardsRequest = loadVerifiedJson<import('../core/native').NativeData>(LEADERBOARDS_BUILD.graph).then(async graph => {
      if (graph.source.sourceSha256 !== LEADERBOARDS_BUILD.sourceSha256 || graph.source.unresolved.length) throw new Error('Leaderboards belong to a different source build');
      for (const [name, id] of Object.entries(LEADERBOARDS_BUILD.roots)) if (graph.exports[name] !== id) throw new Error(`Leaderboard source root changed: ${name}`);
      const native = new NativeUI(graph);
      await prepareRecruitRoadArtwork(native);
      return this.leaderboards = native;
    }).catch(error => { this.leaderboardsRequest = null; throw error; });
    return this.leaderboardsRequest;
  }
  mapMaker: MapMakerAssets | null = null;
  mapMakerModifiers: NativeUI | null = null;
  private mapMakerModifiersRequest: Promise<NativeUI> | null = null;
  async ensureMapMakerModifiers() {
    if (this.mapMakerModifiers) return this.mapMakerModifiers;
    if (!this.mapMakerModifiersRequest) this.mapMakerModifiersRequest = loadVerifiedJson<import('../core/native').NativeData>(MAPMAKER_MODIFIERS_BUILD.graph).then(async graph => {
      if (graph.source.sourceSha256 !== MAPMAKER_MODIFIERS_BUILD.sourceSHA || graph.source.unresolved.length)
        throw new Error('Map Maker modifiers belong to a different source build');
      for (const [name, id] of Object.entries(MAPMAKER_MODIFIERS_BUILD.roots))
        if (graph.exports[name] !== id) throw new Error(`Map Maker modifier root changed: ${name}`);
      const native = new NativeUI(graph);
      await prepareRecruitRoadArtwork(native, ['popup_editor_modifier', 'modifier_item',
        ...MAPMAKER_MODIFIER_ROWS.flatMap(row => row.iconExport === null ? [] : [row.iconExport])]);
      return this.mapMakerModifiers = native;
    }).catch(error => { this.mapMakerModifiersRequest = null; throw error; });
    return this.mapMakerModifiersRequest;
  }
  private mapMakerRequest: Promise<MapMakerAssets> | null = null;
  async ensureMapMaker(base: GameData) {
    if (this.mapMaker) return this.mapMaker;
    if (!this.mapMakerRequest) this.mapMakerRequest = Promise.all([
      loadVerifiedJson<import('../core/native').NativeData>(MAPMAKER_BUILD.graph),
      loadVerifiedJson<{ catalogue: MapMakerCatalogue; environment: Pick<GameData, 'themes' | 'environmentModels'> & { build: GameData['build'] } }>(MAPMAKER_BUILD.data),
      loadVerifiedJson<import('../core/native').NativeData>(MAPMAKER_BANNER_BUILD.graph),
      loadVerifiedJson<{ build: GameData['build']; models: Record<string, string>; identities: Record<string, string> }>(MAPMAKER_SPECIAL_BUILD.data),
      ensureCombatData(base),
    ]).then(async ([graph, data, bannerGraph, specials]) => {
      if (graph.source.sourceSha256 !== MAPMAKER_BUILD.sourceSha256 || graph.source.unresolved.length || data.environment.build.sha !== base.build.sha || data.environment.build.version !== base.build.version) throw new Error('Map Maker belongs to a different source build');
      for (const [name, id] of Object.entries(MAPMAKER_BUILD.roots)) if (graph.exports[name] !== id) throw new Error(`Map Maker source root changed: ${name}`);
      if (bannerGraph.source.sourceSha256 !== MAPMAKER_BANNER_BUILD.sourceSHA || bannerGraph.source.unresolved.length) throw new Error('Map Maker banners belong to a different source build');
      for (const [name, id] of Object.entries(MAPMAKER_BANNER_BUILD.roots)) if (bannerGraph.exports[name] !== id) throw new Error(`Map Maker banner root changed: ${name}`);
      const native = new NativeUI(graph), banners = new NativeUI(bannerGraph);
      await Promise.all([prepareRecruitRoadArtwork(native), prepareRecruitRoadArtwork(banners)]);
      if (specials.build.version !== base.build.version || specials.build.sha !== base.build.sha) throw new Error('Special tiles belong to another build');
      const game = mapMakerGame(base, data.catalogue, data.environment);
      for (const [id, path] of Object.entries(specials.models)) if (game.environmentModels[id] && game.environmentModels[id] !== path) throw new Error(`Special model identity collision: ${id}`);
      for (const id of Object.values(specials.identities)) if (!specials.models[id]) throw new Error(`Special model is missing: ${id}`);
      const specialTileModels = specialRenderModels(game.tiles, specials.models, specials.identities);
      return this.mapMaker = { native, banners, catalogue: data.catalogue, game: { ...game, environmentModels: { ...game.environmentModels, ...specials.models }, specialTileModels }, materials: MAPMAKER_SPECIAL_BUILD.materials };
    }).catch(error => { this.mapMakerRequest = null; throw error; });
    return this.mapMakerRequest;
  }
  friendly: NativeUI | null = null;
  private friendlyRequest: Promise<NativeUI> | null = null;
  async ensureFriendly() {
    if (this.friendly) return this.friendly;
    if (!this.friendlyRequest) this.friendlyRequest = loadVerifiedJson<import('../core/native').NativeData>(FRIENDLY_BUILD.graph).then(async source => {
      const native = validateFriendlyGraph(source);
      await prepareRecruitRoadArtwork(native);
      return this.friendly = native;
    }).catch(error => { this.friendlyRequest = null; throw error; });
    return this.friendlyRequest;
  }
  records: RecordsAssets | null = null;
  private recordsRequest: Promise<RecordsAssets> | null = null;
  async ensureRecords() {
    if (this.records) return this.records;
    if (!this.recordsRequest) this.recordsRequest = Promise.all([
      loadVerifiedJson<import('../core/native').NativeData>(RECORDS_BUILD.graph),
      loadVerifiedJson<RecordsData>(RECORDS_BUILD.data),
      this.ensureHomeResourcePopover(),
    ]).then(async ([graph, data, tooltipNative]) => {
      const records = validateRecords(graph, data);
      records.tooltipNative = tooltipNative;
      await prepareRecruitRoadArtwork(records.native);
      return this.records = records;
    }).catch(error => { this.recordsRequest = null; throw error; });
    return this.recordsRequest;
  }
  passScreen: NativeUI | null = null;
  passRewards: NativeUI | null = null;
  private passScreenRequest: Promise<NativeUI> | null = null;
  async ensurePassScreen() {
    if (this.passScreen) return this.passScreen;
    if (!this.passScreenRequest) this.passScreenRequest = loadVerifiedJson<import('../core/native').NativeData>(PASS_SCREEN_BUILD.graph).then(async data => {
      const native = validatePassScreen(data);
      const rewardData = await loadVerifiedJson<NativeData>(PASS_REWARD_BUILD);
      if (rewardData.source.sourceSha256 !== PASS_REWARD_BUILD.sourceSha256 || rewardData.source.unresolved.length) throw new Error('Pass rewards source changed');
      this.passRewards = new NativeUI(rewardData);
      await preparePassScreenArtwork(native, this.texts);
      return this.passScreen = native;
    }).catch(error => { this.passScreenRequest = null; throw error; });
    return this.passScreenRequest;
  }
  passInformation: NativeUI | null = null;
  private passInformationRequest: Promise<NativeUI> | null = null;
  async ensurePassInformation() {
    if (this.passInformation) return this.passInformation;
    if (!this.passInformationRequest) this.passInformationRequest = loadVerifiedJson<import('../core/native').NativeData>(PASS_INFORMATION_GRAPH).then(async graph => {
      if (graph.source.sourceSha256 !== 'b18637de41b817123ee3084770021aa9966f0dd007e02cc263dc7eec611487a2' || graph.source.unresolved.length) throw new Error('Vault information belongs to a different source build');
      const native = new NativeUI(graph);
      await prepareRecruitRoadArtwork(native);
      return this.passInformation = native;
    }).catch(error => { this.passInformationRequest = null; throw error; });
    return this.passInformationRequest;
  }
  lobbyFeeds: NativeUI | null = null;
  private lobbyFeedsRequest: Promise<NativeUI> | null = null;
  async ensureLobbyFeeds() {
    if (this.lobbyFeeds) return this.lobbyFeeds;
    if (!this.lobbyFeedsRequest) this.lobbyFeedsRequest = loadVerifiedJson<import('../core/native').NativeData>(LOBBY_FEED_BUILD.graph).then(async graph => {
      const native = validateLobbyFeedGraph(graph);
      await prepareRecruitRoadArtwork(native);
      return this.lobbyFeeds = native;
    }).catch(error => { this.lobbyFeedsRequest = null; throw error; });
    return this.lobbyFeedsRequest;
  }
  private resourcePopover: NativeUI | null = null;
  private resourcePopoverRequest: Promise<NativeUI> | null = null;
  async ensureHomeResourcePopover() {
    if (this.resourcePopover) return this.resourcePopover;
    if (!this.resourcePopoverRequest) this.resourcePopoverRequest = loadVerifiedJson<import('../core/native').NativeData>(HOME_RESOURCE_BUILD.graph).then(async data => {
      const native = validateHomeResourceGraph(data);
      await Promise.all(Object.values(data.sprites ?? {}).flatMap(sprite => sprite.tiles ?? [sprite]).map(sprite => new Promise<void>((resolve, reject) => {
        const image = new Image(); image.onload = () => resolve(); image.onerror = () => reject(new Error('Resource popover artwork failed to load')); image.src = sprite.path!;
      })));
      return this.resourcePopover = native;
    }).catch(error => { this.resourcePopoverRequest = null; throw error; });
    return this.resourcePopoverRequest;
  }
  recruitRoad: RecruitRoadAssets | null = null;
  private recruitRoadRequest: Promise<RecruitRoadAssets> | null = null;
  async ensureRecruitRoad() {
    if (this.recruitRoad) return this.recruitRoad;
    if (!this.recruitRoadRequest) this.recruitRoadRequest = Promise.all([
      loadVerifiedJson<import('../core/native').NativeData>(RECRUIT_ROAD_BUILD.graph), loadVerifiedJson<RecruitRoadData>(RECRUIT_ROAD_BUILD.data),
    ]).then(async ([graph, data]) => {
      const result = { native: new NativeUI(graph), data }; validateRecruitRoad(result); await prepareRecruitRoadArtwork(result.native); return this.recruitRoad = result;
    }).catch(error => { this.recruitRoadRequest = null; throw error; });
    return this.recruitRoadRequest;
  }
  clawPresentation: ClawPresentation | null = null;
  private clawPresentationRequest: Promise<ClawPresentation> | null = null;
  async ensureClawPresentation() {
    if (this.clawPresentation) return this.clawPresentation;
    const source = async (identity: { path: string; sha256: string }) => {
      const response = await fetch(identity.path); if (!response.ok) throw new Error(`Claw equipment returned HTTP ${response.status}`);
      const bytes = await response.arrayBuffer(), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
      if (hash !== identity.sha256) throw new Error('Claw equipment source identity changed');
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    };
    if (!this.clawPresentationRequest) this.clawPresentationRequest = Promise.all([NativeUI.load('buffies_equipment'), source(CLAW_PRESENTATION_BUILD), source(CLAW_TEXT_BUILD)])
      .then(([native, data, copy]) => this.clawPresentation = new ClawPresentation(native, data as ClawPresentationData, copy as ClawTextData)).catch(error => { this.clawPresentationRequest = null; throw error; });
    return this.clawPresentationRequest;
  }
  buffiesActors: BuffiesActorLibrary | null = null;
  private buffiesActorsRequest: Promise<BuffiesActorLibrary> | null = null;
  private buffiesActorsGeneration = 0;
  async ensureBuffiesActors() {
    if (this.buffiesActors) return this.buffiesActors;
    if (!this.buffiesActorsRequest) {
      const generation = this.buffiesActorsGeneration;
      const request: Promise<BuffiesActorLibrary> = import('../../render/actors/buffies-actors').then(module => module.BuffiesActorLibrary.load()).then(library => {
        if (generation !== this.buffiesActorsGeneration) { library.dispose(); throw new Error('Buffies actor acquisition was cancelled'); }
        return this.buffiesActors = library;
      }).catch(error => { if (this.buffiesActorsRequest === request) this.buffiesActorsRequest = null; throw error; });
      this.buffiesActorsRequest = request;
    }
    return this.buffiesActorsRequest;
  }
  releaseBuffiesActors() { ++this.buffiesActorsGeneration; this.buffiesActors?.dispose(); this.buffiesActors = null; this.buffiesActorsRequest = null; }
  buffiesDelivery: BuffiesDeliveryCatalogue | null = null;
  private buffiesDeliveryRequest: Promise<BuffiesDeliveryCatalogue> | null = null;
  async ensureBuffiesDelivery() {
    if (this.buffiesDelivery) return this.buffiesDelivery;
    if (!this.buffiesDeliveryRequest) this.buffiesDeliveryRequest = (async () => {
      const response = await fetch(BUFFIES_DELIVERY_SOURCE.path);
      if (!response.ok) throw new Error(`Buffies delivery catalogue returned HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
      if (digest !== BUFFIES_DELIVERY_SOURCE.sha256) throw new Error('Buffies delivery catalogue bytes have changed');
      const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as BuffiesDeliveryCatalogue;
      validateBuffiesDeliveryCatalogue(data); return this.buffiesDelivery = data;
    })().catch(error => { this.buffiesDeliveryRequest = null; throw error; });
    return this.buffiesDeliveryRequest;
  }
  buffies: BuffiesAssets | null = null;
  private buffiesRequest: Promise<BuffiesAssets> | null = null;
  async ensureBuffies() {
    if (this.buffies) return this.buffies;
    if (!this.buffiesRequest) this.buffiesRequest = Promise.all([
      NativeUI.load('buffies'), NativeUI.load('buffies_icons'), NativeUI.load('buffies_common'), NativeUI.load('buffies_portraits'), NativeUI.load('buffies_claw_common'),
      Promise.all(Object.keys(BUFFIES_BUILD.tabIcons).map(async source => [source, await NativeUI.load('buffies_' + source.slice(3, -3))] as const)).then(entries => Object.fromEntries(entries)),
      (async () => {
        const response = await fetch('/assets/native/buffies/data.json');
        if (!response.ok) throw new Error(`Buffies catalogue returned HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
        if (hash !== BUFFIES_BUILD.data) throw new Error('Buffies catalogue bytes have changed');
        return JSON.parse(new TextDecoder().decode(bytes)) as BuffiesData;
      })(),
    ]).then(([native, icons, common, portraits, clawCommon, tabIcons, data]) => {
      const result = { native, icons, common, portraits, clawCommon, tabIcons, data }; validateBuffies(result);
      return this.buffies = result;
    }).catch(error => { this.buffiesRequest = null; throw error; });
    return this.buffiesRequest;
  }
  clubSelectors: ClubSelectorAssets | null = null;
  private clubSelectorsRequest: Promise<ClubSelectorAssets> | null = null;
  async ensureClubSelectors() {
    if (this.clubSelectors) return this.clubSelectors;
    if (!this.clubSelectorsRequest) this.clubSelectorsRequest = Promise.all([NativeUI.load('club_selectors'), (async () => {
      const response = await fetch('/assets/native/club_selectors/data.json');
      if (!response.ok) throw new Error(`Club selector catalogue returned HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
      if (digest !== CLUB_SELECTOR_SOURCE.data) throw new Error('Club selector catalogue bytes have changed');
      return JSON.parse(new TextDecoder().decode(bytes)) as ClubSelectorData;
    })()]).then(([native, data]) => {
      validateClubSelectors(native, data, this.ui.data.source.sourceSha256);
      return this.clubSelectors = { native, data };
    }).catch(error => { this.clubSelectorsRequest = null; throw error; });
    return this.clubSelectorsRequest;
  }
  club: NativeUI | null = null;
  clubCurrent: NativeUI | null = null;
  clubChatExtras: NativeUI | null = null;
  private clubRequest: Promise<NativeUI> | null = null;
  async ensureClub() {
    if (this.club) return this.club;
    if (!this.clubRequest) this.clubRequest = Promise.all([NativeUI.load('club'), this.ensureLeaderboards(), this.ensureClubSelectors(), loadVerifiedJson<NativeData>({
      path: '/assets/native/club_current_5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812/ui.json',
      sha256: '6e151de6dd5be3c723e50d9d91abcabcad5b154617be803f7caeb4845daa7f6a',
    }).then(async graph => {
      if (graph.source.sourceSha256 !== this.ui.data.source.sourceSha256 || graph.source.unresolved.length) throw new Error('Club detail belongs to a different APK build');
      for (const [name, id] of Object.entries({ band_info: 50722, leaderboard_bandplayer_item: 50142, club_members_titles: 50217 })) if (graph.exports[name] !== id) throw new Error(`Club detail root changed: ${name}`);
      const native = new NativeUI(graph);
      await Promise.all(Object.values(graph.textures).map(texture => new Promise<void>((resolve, reject) => {
        const image = new Image(); image.onload = () => resolve(); image.onerror = () => reject(new Error(`Club artwork failed to load: ${texture.path}`)); image.src = texture.path;
      })));
      return native;
    }), loadVerifiedJson<NativeData>({
      path: '/assets/native/club_chat_extras_5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812/ui.json',
      sha256: '99b49f941559c437963e4814b3a117b585341aaf6e9af4dfbe22d590a8abe4d8',
    }).then(graph => {
      if (graph.source.sourceSha256 !== this.ui.data.source.sourceSha256 || graph.source.unresolved.length || graph.exports.chat_footer !== 50521) throw new Error('Club chat belongs to a different APK build');
      return new NativeUI(graph);
    })]).then(([native, , , current, chat]) => {
      validateClub(native, this.ui.data.source.sourceSha256);
      this.clubCurrent = current;
      this.clubChatExtras = chat;
      return this.club = native;
    }).catch(error => { this.clubRequest = null; throw error; });
    return this.clubRequest;
  }
  combatIntro:CombatIntroLibrary|null=null;
  private combatIntroRequest:Promise<CombatIntroLibrary>|null=null;
  private combatIntroGeneration=0;
  async ensureCombatIntro(){
    if(this.combatIntro)return this.combatIntro;
    if(!this.combatIntroRequest){
      const generation=this.combatIntroGeneration;
      this.combatIntroRequest=CombatIntroLibrary.load(this.game).then(library=>{
        if(generation!==this.combatIntroGeneration){library.dispose();throw new Error('Introduction acquisition was cancelled');}
        return this.combatIntro=library;
      }).catch(error=>{if(generation===this.combatIntroGeneration)this.combatIntroRequest=null;throw error;});
    }
    return this.combatIntroRequest;
  }
  releaseCombatIntro(){++this.combatIntroGeneration;this.combatIntro?.dispose();this.combatIntro=null;this.combatIntroRequest=null;}
  combatHud: CombatHudLibrary | null = null;
  private combatHudRequest: Promise<CombatHudLibrary> | null = null;
  private combatHudGeneration = 0;
  async ensureCombatHud() {
    if (this.combatHud) return this.combatHud;
    if (!this.combatHudRequest) {
      const generation = this.combatHudGeneration;
      this.combatHudRequest = CombatHudLibrary.load(this.game).then(library => {
        if (generation !== this.combatHudGeneration) { library.dispose(); throw new Error('Combat HUD acquisition was cancelled'); }
        return this.combatHud = library;
      }).catch(error => { if (generation === this.combatHudGeneration) this.combatHudRequest = null; throw error; });
    }
    return this.combatHudRequest;
  }
  releaseCombatHud() { ++this.combatHudGeneration; this.combatHud?.dispose(); this.combatHud = null; this.combatHudRequest = null; }
  fighterLabels: FighterLabelLibrary | null = null;
  private fighterLabelRequest: Promise<FighterLabelLibrary> | null = null;
  private fighterLabelGeneration = 0;
  async ensureFighterLabels() {
    if (this.fighterLabels) return this.fighterLabels;
    if (!this.fighterLabelRequest) {
      const generation = this.fighterLabelGeneration;
      this.fighterLabelRequest = FighterLabelLibrary.load(this.game).then(library => {
        if (generation !== this.fighterLabelGeneration) { library.dispose(); throw new Error('Fighter label acquisition was cancelled'); }
        return this.fighterLabels = library;
      }).catch(error => { if (generation === this.fighterLabelGeneration) this.fighterLabelRequest = null; throw error; });
    }
    return this.fighterLabelRequest;
  }
  releaseFighterLabels() { ++this.fighterLabelGeneration; this.fighterLabels?.dispose(); this.fighterLabels = null; this.fighterLabelRequest = null; }
  combatControls: CombatControlLibrary | null = null;
  private combatControlRequest: Promise<CombatControlLibrary> | null = null;
  private combatControlGeneration = 0;
  async ensureCombatControls() {
    if (this.combatControls) return this.combatControls;
    if (!this.combatControlRequest) {
      const generation = this.combatControlGeneration;
      this.combatControlRequest = CombatControlLibrary.load(this.game).then(library => {
        if (generation !== this.combatControlGeneration) { library.dispose(); throw new Error('Combat control acquisition was cancelled'); }
        return this.combatControls = library;
      }).catch(error => { if (generation === this.combatControlGeneration) this.combatControlRequest = null; throw error; });
    }
    return this.combatControlRequest;
  }
  releaseCombatControls() { ++this.combatControlGeneration; this.combatControls?.dispose(); this.combatControls = null; this.combatControlRequest = null; }
  starrOpening: StarrOpeningAssets | null = null;
  private starrOpeningRequest: Promise<StarrOpeningAssets> | null = null;
  async ensureStarrOpening() {
    if (this.starrOpening) return this.starrOpening;
    if (!this.starrOpeningRequest) {
      const generation = this.starrDropGeneration;
      this.starrOpeningRequest = (async () => {
        const results = await Promise.allSettled([NativeUI.load('starr_opening'), fetch('/assets/native/starr_opening/data.json').then(async response => {
          if (!response.ok) throw new Error(`Starr opening data returned HTTP ${response.status}`);
          return await response.json() as StarrOpeningData;
        }), this.ensureStarrDrop(), fetch('/assets/starr-drop/manifest.json').then(async response => {
          if (!response.ok) throw new Error(`Starr camera metadata returned HTTP ${response.status}`);
          return await response.json();
        })] as const);
        const failure = results.find(result => result.status === 'rejected'); if (failure?.status === 'rejected') throw failure.reason;
        const [native, data, library, model] = results.map(result => (result as PromiseFulfilledResult<unknown>).value) as [NativeUI, StarrOpeningData, StarrDropLibrary, { build: { version: string; sha: string }; sourceCameras: { perspective: { yfov: number; znear: number; zfar: number } }[]; sourceCameraNodes: { translation: number[] }[] }];
        validateStarrOpening(data, native, this.game.build);
        const projection = model.sourceCameras[0]?.perspective, position = model.sourceCameraNodes[0]?.translation;
        if (model.build.sha !== this.game.build.sha || !projection || ![projection.yfov, projection.znear, projection.zfar].every(Number.isFinite) || projection.yfov <= 0 || projection.yfov >= Math.PI || projection.znear <= 0 || projection.zfar <= projection.znear || position?.length !== 3 || !position.every(Number.isFinite)) throw new Error('Starr opening camera metadata is unresolved');
        if (!native.data.sprites) throw new Error('Starr opening shape rasters are missing');
        const paths = [...new Set(Object.values(native.data.sprites).flatMap(sprite => (sprite.tiles ?? [sprite]).map(tile => tile.path)))];
        const decoded = await Promise.allSettled(paths.map(async path => {
          if (!path) throw new Error('Starr opening raster path is missing');
          const image = new Image(); image.src = path;
          try { await image.decode(); } catch { throw new Error(`Starr opening raster could not load: ${path}`); }
          if (!image.naturalWidth || !image.naturalHeight) throw new Error(`Starr opening raster is empty: ${path}`);
          return image;
        }));
        const missing = decoded.find(result => result.status === 'rejected'); if (missing?.status === 'rejected') throw missing.reason;
        if (generation !== this.starrDropGeneration) throw new Error('Starr opening acquisition was cancelled');
        return this.starrOpening = { native, data, library, images: decoded.map(result => (result as PromiseFulfilledResult<HTMLImageElement>).value), camera: { ...projection, position } };
      })().catch(error => { if (generation === this.starrDropGeneration) this.starrOpeningRequest = null; throw error; });
    }
    return this.starrOpeningRequest;
  }
  starrDrop: StarrDropLibrary | null = null;
  private starrDropRequest: Promise<StarrDropLibrary> | null = null;
  private starrDropGeneration = 0;
  async ensureStarrDrop() {
    if (this.starrDrop) return this.starrDrop;
    if (!this.starrDropRequest) {
      const generation = this.starrDropGeneration;
      this.starrDropRequest = import('../../render/actors/starr-drop').then(module => module.StarrDropLibrary.load(this.game.build)).then(library => {
        if (generation !== this.starrDropGeneration) { library.dispose(); throw new Error('Starr Drop acquisition was cancelled'); }
        return this.starrDrop = library;
      }).catch(error => { if (generation === this.starrDropGeneration) this.starrDropRequest = null; throw error; });
    }
    return this.starrDropRequest;
  }
  releaseStarrDrop() {
    ++this.starrDropGeneration; this.starrDrop?.dispose(); this.starrDrop = null; this.starrDropRequest = null;
    this.starrOpening = null; this.starrOpeningRequest = null;
  }
  rewards: { native: NativeUI; data: RewardPresentationData; doubler?: NativeUI; doublerImages?: HTMLImageElement[] } | null = null;
  private rewardsRequest: Promise<NonNullable<NativeAssets['rewards']>> | null = null;
  async ensureRewards() {
    if (this.rewards) return this.rewards;
    if (!this.rewardsRequest) this.rewardsRequest = Promise.all([NativeUI.load('rewards'), fetch('/assets/native/rewards/data.json').then(async response => {
      if (!response.ok) throw new Error(`Reward presentation returned HTTP ${response.status}`);
      return await response.json() as RewardPresentationData;
    }), NativeUI.load('reward_doubler')]).then(async ([native, data, doubler]) => {
      validateRewardPresentation(data, native, this.game.build.sha);
      validateDoublerPresentation(doubler, this.game.build.sha);
      if (!doubler.data.sprites) throw new Error('Doubler shape rasters are missing');
      const paths = [...new Set(Object.values(doubler.data.sprites).flatMap(sprite => (sprite.tiles ?? [sprite]).map(tile => tile.path)))];
      const decoded = await Promise.allSettled(paths.map(async path => {
        if (!path) throw new Error('Doubler raster path is missing');
        const image = new Image(); image.src = path;
        try { await image.decode(); } catch { throw new Error(`Doubler raster could not load: ${path}`); }
        if (!image.naturalWidth || !image.naturalHeight) throw new Error(`Doubler raster is empty: ${path}`);
        return image;
      }));
      const failure = decoded.find(result => result.status === 'rejected'); if (failure?.status === 'rejected') throw failure.reason;
      return this.rewards = { native, data, doubler, doublerImages: decoded.map(result => (result as PromiseFulfilledResult<HTMLImageElement>).value) };
    }).catch(error => { this.rewardsRequest = null; throw error; });
    return this.rewardsRequest;
  }
  quests: { native: NativeUI; data: QuestsData } | null = null;
  private questsRequest: Promise<NonNullable<NativeAssets['quests']>> | null = null;
  async ensureQuests() {
    if (this.quests) return this.quests;
    if (!this.questsRequest) this.questsRequest = Promise.all([NativeUI.load('quests'), fetch('/assets/native/quests/data.json').then(async response => {
      if (!response.ok) throw new Error(`Quest data returned HTTP ${response.status}`);
      return await response.json() as QuestsData;
    })]).then(([native, data]) => {
      validateQuests(data, native, this.game.build.sha);
      return this.quests = { native, data };
    }).catch(error => { this.questsRequest = null; throw error; });
    return this.questsRequest;
  }
  trophyWorld: { native: NativeUI; minimap: NativeUI; data: TrophyWorldData } | null = null;
  private trophyRequest: Promise<NonNullable<NativeAssets['trophyWorld']>> | null = null;
  private trophyScenes = new Map<string, NativeUI>();
  private trophySceneRequests = new Map<string, Promise<NativeUI>>();
  async ensureTrophyWorld() {
    if (this.trophyWorld) return this.trophyWorld;
    if (!this.trophyRequest) this.trophyRequest = Promise.all([NativeUI.load('trophy_world_common'), NativeUI.load('trophy_world_minimap'), fetch('/assets/native/trophy_world_common/data.json').then(async response => {
      if (!response.ok) throw new Error(`Trophy World data returned HTTP ${response.status}`);
      return await response.json() as TrophyWorldData;
    })]).then(([native, minimap, data]) => {
      validateTrophyWorld(data, this.game.build.sha);
      if (native.data.source.sourceSha256 !== TROPHY_BUILD.scenes.trophy_world_common || minimap.data.source.sourceSha256 !== TROPHY_BUILD.scenes.trophy_world_minimap) throw new Error('Trophy World interface belongs to a different APK build');
      return this.trophyWorld = { native, minimap, data };
    }).catch(error => { this.trophyRequest = null; throw error; });
    return this.trophyRequest;
  }
  async ensureTrophyScene(name: string) {
    if (!this.trophyWorld || !Object.hasOwn(TROPHY_BUILD.scenes, name)) throw new Error(`Unknown Trophy World scene: ${name}`);
    if (this.trophyScenes.has(name)) return this.trophyScenes.get(name)!;
    if (!this.trophySceneRequests.has(name)) this.trophySceneRequests.set(name, NativeUI.load(name).then(native => {
      if (native.data.source.sourceSha256 !== this.trophyWorld!.data.sceneHashes[name]) throw new Error(`Trophy World scene belongs to a different APK build: ${name}`);
      this.trophyScenes.set(name, native); return native;
    }).catch(error => { this.trophySceneRequests.delete(name); throw error; }));
    return this.trophySceneRequests.get(name)!;
  }

  shop: { native: NativeUI; icons: NativeUI; oddities: NativeUI; season: NativeUI; passBanner: NativeUI; data: ShopData; bindings: ShopBindings; tabButtons?: ReadonlyMap<string, NativeUI> } | null = null;
  private shopRequest: Promise<NonNullable<NativeAssets['shop']>> | null = null;
  navigation: NativeUI | null = null;
  socialRows: NativeUI | null = null;
  private socialRowsRequest: Promise<NativeUI> | null = null;
  async ensureSocialRows() {
    if (this.socialRows) return this.socialRows;
    if (!this.socialRowsRequest) this.socialRowsRequest = loadVerifiedJson<NativeData>(SOCIAL_SOURCE_BUILD).then(graph => {
      if (graph.source.sourceSha256 !== SOCIAL_SOURCE_BUILD.sourceSha256 || graph.source.unresolved.length
        || Object.entries(SOCIAL_SOURCE_BUILD.roots).some(([root, id]) => graph.exports[root] !== id)) throw new Error('Social source graph changed');
      return this.socialRows = new NativeUI(graph);
    }).catch(error => { this.socialRowsRequest = null; throw error; });
    return this.socialRowsRequest;
  }
  private navigationRequest: Promise<NativeUI> | null = null;
  results: NativeUI | null = null;
  private resultRequest: Promise<NativeUI> | null = null;
  brawlerDetails: NativeUI | null = null;
  private detailRequest: Promise<NativeUI> | null = null;
  battlelog: NativeUI | null = null;
  battlelogData: BattlelogData | null = null;
  private battlelogRequest: Promise<NativeUI> | null = null;
  private battlelogDataRequest: Promise<BattlelogData> | null = null;
  profile: NativeUI | null = null;
  profileControls: NativeUI | null = null;
  profileBadges: ProfileBadges | null = null;
  profileBackground: NativeUI | null = null;
  profileData: ProfileData | null = null;
  private profileRequest: Promise<NativeUI> | null = null;
  private information: BrawlerInfo | null = null;
  private informationRequest: Promise<BrawlerInfo> | null = null;
  get info() {
    if (!this.information) throw new Error('Brawler information has not been prepared');
    return this.information;
  }
  private constructor(readonly ui: NativeUI, readonly background: NativeUI, readonly loading: NativeUI, readonly loadingJingle: ThemedLoadingAssets['jingle'], readonly texts: Record<string, string>, readonly emblems: BrawlerEmblems, readonly game: GameData, readonly lobbyTheme: LobbyTheme, private readonly lobbyBackground: NativeUI) {}

  static async load(game: GameData, lobbyTheme: LobbyTheme = 'Default') {
    const defaultBackground = loadLobbyBackground('Default');
    const [ui, background, loadingAssets, response, emblemResponse, lobbyBackground] = await Promise.all([
      loadMainUi('lobby-core'), defaultBackground, loadThemedLoading(lobbyTheme), fetch('/assets/native/texts.json'), fetch('/assets/brawler-ui/manifest.json'),
      lobbyTheme === 'Default' ? defaultBackground : loadLobbyBackground(lobbyTheme)
    ]);
    if (!response.ok) throw new Error(`Native localization returned HTTP ${response.status}`);
    if (!emblemResponse.ok) throw new Error('Native brawler emblem files are missing. Run their extraction.');
    const texts = await response.json(), emblems = await emblemResponse.json() as BrawlerEmblems;
    for (const brawler of game.roster) if (!emblems[brawler.id]?.emblem) throw new Error(`Native brawler emblem is missing: ${brawler.id}`);
    const assets = new NativeAssets(ui, background, loadingAssets.native, loadingAssets.jingle, texts, emblems, game, lobbyTheme, lobbyBackground);
    await assets.ensureBattlelogArt();
    return assets;
  }

  bindEmblem(state: NativeState, path: string, id: string) {
    const source = this.emblems[id]?.emblem;
    if (!source) throw new Error(`Native brawler emblem is unresolved: ${id}`);
    state.images ??= new Map();
    state.images.set(path, { href: source.path, x: source.offset[0], y: source.offset[1], width: source.size[0], height: source.size[1] });
  }

  async ensureBrawlerDetails() {
    if (this.brawlerDetails && this.information && this.heroRightScene) return this.brawlerDetails;
    if (!this.detailRequest) this.detailRequest = Promise.all([
      NativeUI.load('brawler_info'), this.ensureBrawlerInformation(), this.ensureMainScene('brawler-detail-route-ui'), this.ensureHeroRight()
    ]).then(([native]) => {
      if (native.data.source.sourceSha256 !== this.ui.data.source.sourceSha256) throw new Error('Brawler interface belongs to a different APK build');
      return this.brawlerDetails = native;
    }).catch(error => { this.detailRequest = null; throw error; });
    return this.detailRequest;
  }

  private async ensureBrawlerInformation() {
    if (this.information) return this.information;
    if (!this.informationRequest) this.informationRequest = Promise.all([loadVerifiedJson<BrawlerInfoData>({
      path: '/assets/brawler-info.json', sha256: '3f5571b9ae5ed86df1de062d6727a88bb2a951b2a9b05aebc3848abbeca14b93'
    }), ensureCombatData(this.game)]).then(([source]) => this.information = new BrawlerInfo(this.game, source, this.texts))
      .catch(error => { this.informationRequest = null; throw error; });
    return this.informationRequest;
  }

  async ensureNavigation() {
    await this.ensureInterfaceCorrections();
    await this.ensureSocialRows();
    if (this.navigation) return this.navigation;
    if (!this.navigationRequest) this.navigationRequest = NativeUI.load('navigation').then(native => {
      if (native.data.source.sourceSha256 !== this.ui.data.source.sourceSha256) throw new Error('Navigation interface belongs to a different APK build');
      return this.navigation = native;
    }).catch(error => { this.navigationRequest = null; throw error; });
    return this.navigationRequest;
  }

  async ensureShop() {
    await this.ensureCatalogueCards();
    if (this.shop) return this.shop;
    if (!this.shopRequest) this.shopRequest = Promise.all([NativeUI.load('shop'), NativeUI.load('shop_icons'), NativeUI.load('shop_oddities_background'), loadVerifiedJson<ShopData>(SHOP_DATA_BUILD), this.ensureMainScene('shop-route-ui'), loadVerifiedJson<NativeData>(SHOP_PASS_BANNER_BUILD.graph),
      Promise.all((Object.keys(SHOP_TAB_BUTTON_PACKAGES) as ShopTabButtonConfigId[]).map(async configId =>
        [configId, new NativeUI(await loadShopTabButtonData(configId))] as const)),
      loadShopThemeBackground(),
    ]).then(([native, icons, oddities, data, , passBannerData, tabButtons, season]) => {
      if (data.build.sha !== this.game.build.sha || data.sceneHashes.shop !== SHOP_BUILD.shop || data.sceneHashes.icons !== SHOP_BUILD.icons || data.sceneHashes.oddities !== SHOP_BUILD.oddities || data.sceneHashes.shop !== native.data.source.sourceSha256 || data.sceneHashes.icons !== icons.data.source.sourceSha256 || data.sceneHashes.icons !== this.ui.data.source.sourceSha256 || data.sceneHashes.oddities !== oddities.data.source.sourceSha256) throw new Error('Shop resources belong to a different APK build');
      const bindings = new ShopBindings(data, native, this.texts); bindings.validateCatalog();
      const passBanner = validateShopPassBanner(passBannerData);
      return this.shop = { native, icons, oddities, season, passBanner, data, bindings, tabButtons: new Map(tabButtons) };
    }).catch(error => { this.shopRequest = null; throw error; });
    return this.shopRequest;
  }

  catalogueCards: NativeUI | null = null;
  private catalogueCardsRequest: Promise<NativeUI> | null = null;
  async ensureCatalogueCards() {
    if (this.catalogueCards) return this.catalogueCards;
    if (!this.catalogueCardsRequest) this.catalogueCardsRequest = loadVerifiedJson<NativeData>(CATALOGUE_CARD_BUILD).then(graph => {
      if (graph.source.sourceSha256 !== CATALOGUE_CARD_BUILD.sourceSha256 || graph.source.unresolved.length || graph.exports.offer_panel_small === undefined) throw new Error('Catalogue card source changed');
      return this.catalogueCards = new NativeUI(graph);
    }).catch(error => { this.catalogueCardsRequest = null; throw error; });
    return this.catalogueCardsRequest;
  }

  async ensureBattlelogArt() {
    if (this.battlelog) return this.battlelog;
    if (!this.battlelogRequest) this.battlelogRequest = NativeUI.load('battlelog').then(native => {
      if (native.data.source.sourceSha256 !== this.ui.data.source.sourceSha256) throw new Error('Battle log belongs to a different APK build');
      return this.battlelog = native;
    }).catch(error => { this.battlelogRequest = null; throw error; });
    return this.battlelogRequest;
  }

  async ensureBattlelog() {
    const native = await this.ensureBattlelogArt();
    if (this.battlelogData) return native;
    if (!this.battlelogDataRequest) this.battlelogDataRequest = fetch('/assets/native/battlelog/data.json').then(async response => {
      if (!response.ok) throw new Error(`Battle log data returned HTTP ${response.status}`);
      return await response.json() as BattlelogData;
    }).then(data => {
      if (data.build.sha !== this.game.build.sha) throw new Error('Battle log belongs to a different APK build');
      for (const mode of new Set(this.game.maps.map(map => map.GameModeVariation))) if (!data.modes[mode] || native.data.exports[data.modes[mode].GameModeIconName] === undefined) throw new Error(`Native battle log mode icon is unresolved: ${mode}`);
      for (const brawler of this.game.roster) if (!data.portraits[brawler.id]) throw new Error(`Battle log portrait is unresolved: ${brawler.id}`);
      return this.battlelogData = data;
    }).catch(error => { this.battlelogDataRequest = null; throw error; });
    await this.battlelogDataRequest;
    return native;
  }

  async ensureResults() {
    if (this.results) return this.results;
    if (!this.resultRequest) this.resultRequest = NativeUI.load('results').then(native => {
      if (native.data.source.sourceSha256 !== this.ui.data.source.sourceSha256) throw new Error('Result interface belongs to a different APK build');
      return this.results = native;
    }).catch(error => { this.resultRequest = null; throw error; });
    return this.resultRequest;
  }

  async ensureProfile() {
    if (this.profile) return this.profile;
    if (!this.profileRequest) this.profileRequest = Promise.all([NativeUI.load('profile'), NativeUI.load('profile_controls'), fetch('/assets/native/profile/data.json').then(async response => {
      if (!response.ok) throw new Error(`Profile data returned HTTP ${response.status}`);
      return await response.json() as ProfileData;
    }), loadProfileBackground(), ProfileBadges.load(this.game.roster)]).then(([native, controls, data, background, badges]) => {
      if (native.data.source.sourceSha256 !== PROFILE_BUILD.sourceSha256 || controls.data.source.sourceSha256 !== this.ui.data.source.sourceSha256 || data.build.sha !== this.game.build.sha) throw new Error('Profile interface belongs to a different APK build');
      this.profileControls = controls;
      this.profileBadges = badges;
      this.profileBackground = background;
      this.profileData = data;
      return this.profile = native;
    }).catch(error => { this.profileRequest = null; throw error; });
    return this.profileRequest;
  }

  state(native: NativeUI, name: string): Required<Pick<NativeState, 'hidden' | 'frames' | 'text' | 'actions' | 'images' | 'transforms' | 'loops'>> {
    const state = { loops: new Map<string, import('../core/native-motion').NativeLoop>(), hidden: new Set<string>(), frames: new Map<string, string | number>(), text: new Map<string, string>(), actions: new Map<string, string>(), images: new Map<string, { href: string; x: number; y: number; width: number; height: number }>(), transforms: new Map<string, [number, number, number, number, number, number]>() };
    for (const entry of native.describe(name, 16)) {
      const leaf = entry.path.split('/').at(-1)!;
      if (leaf.startsWith('TID_') && this.texts[leaf]) state.text.set(entry.path, this.texts[leaf]);
      if (['notification', 'hit_area', 'bounds'].includes(leaf)) state.hidden.add(entry.path);
    }
    return state;
  }

  backdrop(context: 'default' | 'lobby' = 'default') {
    const { width, height } = viewport();
    const theme = context === 'lobby' ? this.lobbyTheme : 'Default';
    const background = context === 'lobby' ? this.lobbyBackground : this.background;
    const root = LOBBY_BACKGROUNDS[theme].root;
    const loops = lobbyBackgroundLoops(background, theme);
    return `<div class="native-backdrop">${background.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2, scale: Math.max(width / 1024, height / 576) }], { loops, hidden: lobbyBackgroundHidden(background, theme) })}</div>`;
  }

  lobbyBackdropSource() {
    return { data: this.lobbyBackground.data, root: LOBBY_BACKGROUNDS[this.lobbyTheme].root };
  }
}
