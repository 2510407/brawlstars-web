import { nativeEventInfo } from '../lobby/native-event-info';
import { BRAWLER_COLORS, MODE_INFO } from '../../game/core/config';
import { number } from '../../game/core/math';
import type { Match } from '../../game/core/match';
import type { Arena, BrawlerData, Fighter, GameData, MatchResult, Mode } from '../../game/core/types';
import { socialPreferences, type ProfileStore, type SocialPreferences } from '../../platform/profile/profile';
import { SETTINGS_INFORMATION } from '../settings/settings-information';
import { openProjectLink } from '../core/project-links';
import { escape, icon } from '../core/icons';
import { NativeUI, type NativeState } from '../core/native';
import { NativeDefinitionPool } from '../core/native-definitions';
import { nativeHome } from '../lobby/native-home';
import { homeTrophyRewardBindings } from '../lobby/home-trophy-reward-binding';
import { nativeFriendly } from '../social/native-friendly';
import type { FriendlyRoom } from '../../platform/social/friendly-room';
import { nativeLoading } from '../loading/native-loading';
import { LoadingProgress } from '../loading/loading-progress';
import type { ThemedLoadingCanvas } from '../loading/themed-loading-canvas';
import { NativeAssets, viewport } from './native-assets';
import { brawlerScreen, collectionCategories, collectionScreen, nativeBrawlerCard, nativeHeader, settingsScreen } from '../core/native-screens';
import { settingsPanelArt } from '../settings/settings-panel';
import { nativeModeSelector } from '../lobby/native-mode-selector';
import { settingsAudioLevel } from '../settings/settings-layout';
import { CURRENT_COLLECTION_SORT_LABELS, CURRENT_COLLECTION_SORT_ORDER, isCatalogueCollectionSort, type CatalogueCollectionSort } from '../collection/current-collection-sort';
import { COLLECTION_LAYOUT } from '../collection/current-collection-layout';
import { CombatHudView } from '../combat/native-combat-hud';
import { TrainingHudView } from '../combat/native-training-hud';
import { NativeTrainingControlsView, type TrainingFooterLibrary } from '../combat/native-training-controls';
import { nativeBrawlerInformation } from '../collection/native-brawler-info';
import { nativeBattlelog, updateBattlelogAges, HISTORY_LAYOUT } from '../profile/native-battlelog';
import { nativeProfile, nativeProfileName, profileActorSlot } from '../profile/native-profile';
import { mountProfileActor } from '../profile/profile-actor-layer';
import { mountProfileScroll } from '../profile/profile-scroll-layer';
import { ShopBackgroundView } from '../shop/shop-background-view';
import { shopBackgroundForTab, shopBackgroundPlacement } from '../shop/shop-background';
import { syncCollectionSectionHeader } from '../collection/collection-section-header';
import { nativeResults, resultActorSlots, type ResultActorSlot, type ResultStage } from '../combat/native-results';
import { nativeLobbyMenu, nativeFriends, nativeTeam, nativeFriendInput, nativeSocialSettings, nativeTeamCode, navigationTimeline, navigationText, type FriendsTab, type NavigationKind } from './native-navigation';
import { TrophyRoadView } from '../progression/native-trophy-world';
import { nativeShop, nativeShopNotice, nativeShopPassBanner, shopPassBannerState, SHOP_TABS, type ShopTab } from '../shop/native-shop';
import { NativeMotionPlayer } from '../core/native-motion';
import { nativeQuests, questAccessMessage } from '../progression/native-quests';
import { nativeRewardBackdrop, RewardView } from '../progression/native-rewards';
import { nextPendingPresentation, validateLedger } from '../../platform/progression/progression';
import { resolveNativeDelivery } from '../../platform/data/native-delivery';
import { StarrOpeningView, type StarrOpeningOptions } from '../progression/native-starr-opening';
import { CombatControlsView } from '../combat/native-combat-controls';
import { CombatIntroView } from '../combat/native-combat-intro';
import { ClubView } from '../social/native-club';
import { BuffiesView } from '../progression/native-buffies';
import { RecruitRoadView } from '../progression/native-recruit-road';
import { HomeResourcePopover, isHomeResource } from '../lobby/home-resource-popover';
import { NativeLobbyFeedView, type LobbyFeedRoute, type LobbyFeedState } from '../lobby/native-lobby-feeds';
import { nativePassInformation } from '../progression/native-pass-information';
import { NativePassScreenView } from '../progression/native-pass-screen';
import { RecordsView } from '../progression/native-records';
import type { ClawSound } from '../progression/native-claw';
import type { ModelLibrary } from '../../render/actors/models';
import type { MapMakerSession } from '../../platform/mapmaker/mapmaker';
import { MapMakerView } from '../mapmaker/native-mapmaker';
import { NativeLeaderboardsView, type NativeLeaderboardsOptions } from '../social/native-leaderboards';
import { NativeInboxView } from '../social/native-inbox';
import { loadNativeShopCatalogue, renderNativeShopCatalogue, bindNativeShopCatalogue, createNativeShopCatalogueState } from '../shop/native-shop-catalogue';
import { localSocial } from '../../platform/social/local-social';
import { renderInboxHeader } from '../social/inbox-render';
import { NativeRankedView } from '../lobby/native-ranked';
import { NativeRankedLeaderboardsView } from '../lobby/native-ranked-leaderboards';
import { NativeSkinSelectorView } from '../collection/native-skin-selector';
import type { SelectorAssets } from '../collection/skin-selector-assets';
import type { SelectorChoice } from '../../platform/profile/skin-selector-account';

const LOADING_TIPS = ['Collect gems. Protect your carrier.', 'Hide in bushes to stay out of sight.', 'Stop attacking to regenerate health.', 'A full yellow ring means your Super is ready.'];

export class AppUI {
  private skinSelectorView: NativeSkinSelectorView | null = null;
  private readonly loadingProgress = new LoadingProgress();
  private loadingPresentation = '';
  private loadingArtwork: ThemedLoadingCanvas | null = null;
  private loadingContext: { progress: number; message: string } | null = null;

  setLoadingArtwork(artwork: ThemedLoadingCanvas) {
    this.loadingArtwork?.dispose(); this.loadingArtwork = artwork;
    artwork.onChange = () => this.refreshLoading();
    this.refreshLoading();
  }

  private refreshLoading() {
    if (!this.loadingContext || !this.root.querySelector('.loading-screen')) return;
    this.loadingPresentation = '';
    this.loading(this.loadingContext.progress, this.loadingContext.message);
  }
  private rankedView: NativeRankedView | null = null;
  cancelRankedLoad: (() => boolean) | null = null;
  get rankedOwner(): object { return this.dialog ?? this.root; }
  ranked(returnFocus?: HTMLElement) {
    if (!this.assets?.rankedTrack) throw new Error('Ranked resources are not prepared');
    this.nativePage('', 'ranked');
    try { this.rankedView = new NativeRankedView(this.dialog!, this.assets.rankedTrack, this.assets); }
    catch (error) { this.close(); this.rankedLoadFailure(error instanceof Error ? error.message : String(error), returnFocus); return; }
    if (returnFocus?.isConnected) this.previousFocus = returnFocus;
    this.dialog!.setAttribute('aria-label', this.assets.texts.TID_RANKED_TRACK_TITLE);
    this.dialog!.querySelector<SVGElement>('[data-action="close"]')?.focus({ preventScroll: true });
  }
  rankedLoadFailure(message: string, returnFocus?: HTMLElement) {
    this.nativeNotice('COULD NOT LOAD', message, { label: 'RETRY', action: 'ranked' });
    if (returnFocus?.isConnected) this.previousFocus = returnFocus;
    this.dialog?.querySelector<SVGElement>('[data-action="ranked"]')?.focus({ preventScroll: true });
  }
  private resizeRanked(_dialog: HTMLDialogElement) { this.rankedView?.resize(); }
  get rankedDiagnostics() { return this.rankedView?.diagnostics ?? null; }
  rankedOverview() {
    if (!this.assets) return;
    this.trophyMessage(this.assets.texts.TID_RANKED_INFO_TITLE, [1, 2, 3].map(index => this.assets!.texts[`TID_RANKED_INFO_TEXT_${index}`]).join('\n\n'));
    this.dialog?.querySelector<SVGElement>('[data-action="close"]')?.focus({ preventScroll: true });
  }
  private brawlerCollectionReturn: { dialog: HTMLDialogElement; value: string; logicalScroll: number } | null = null;
  private collectionLogicalScroll = 0;
  cancelBrawlerSelectorLoad: (() => boolean) | null = null;
  cancelModeSelectorLoad: (() => boolean) | null = null;
  private inboxView: NativeInboxView | null = null;
  cancelInboxLoad: (() => boolean) | null = null;
  get inboxOwner(): object { return this.dialog ?? this.root; }

  inbox(native: NativeUI) {
    if (!this.assets) throw new Error('Native resources are not prepared');
    if (this.dialog?.classList.contains('native-nav-menu') && !this.infoParent) {
      const dialog = document.createElement('dialog');
      dialog.className = 'native-page native-inbox'; dialog.setAttribute('aria-label', 'Inbox');
      dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
      this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog;
      this.dialog = dialog; this.root.append(dialog); dialog.showModal();
    } else this.nativePage('', 'inbox');
    this.dialog!.setAttribute('aria-label', 'Inbox');
    try {
      this.inboxView = new NativeInboxView(this.dialog!, {
        native, texts: this.assets.texts, backdrop: () => this.assets!.backdrop(),
        header: () => { const { width, height } = viewport(); return renderInboxHeader(this.assets!.ui, this.assets!.texts, width, height); },
        close: () => this.back(), home: () => this.close(),
      });
      this.inboxView.focus();
    } catch (error) { this.back(); throw error; }
  }

  inboxLoadFailure(message: string) { this.nativeNotice('COULD NOT LOAD', message, { label: 'RETRY', action: 'inbox' }); }

  private mapMakerView: MapMakerView | null = null;
  mapMaker(session: MapMakerSession, library: ModelLibrary) {
    if (!this.assets?.mapMaker) throw new Error('Map Maker resources are not prepared');
    this.nativePage('', 'mapmaker');
    this.mapMakerView = new MapMakerView(this.dialog!, this.assets, session, library,
      () => this.onAction('mapmaker-play', ''), () => this.onAction('mapmaker-leave', ''), () => this.onAction('ui-click', ''), () => this.onAction('leaderboards', ''), () => this.cancelLeaderboardLoad?.() ?? false);
    this.mapMakerView.render();
    document.body.dataset.screen = 'mapmaker';
  }
  private localFriendlyRoom: FriendlyRoom | null = null;
  private leaderboardsView: NativeLeaderboardsView | NativeRankedLeaderboardsView | null = null;
  private leaderboardsDialog: HTMLDialogElement | null = null;
  private leaderboardsPreviousScreen: string | undefined;
  cancelLeaderboardLoad: (() => boolean) | null = null;
  get leaderboardOwner(): object { return this.dialog?.classList.contains('native-mapmaker') && this.mapMakerView ? this.mapMakerView.leaderboardOwner : this.dialog ?? this.root; }
  get leaderboardDiagnostics() { return this.leaderboardsView?.diagnostics ?? null; }

  leaderboards(input: Partial<Pick<NativeLeaderboardsOptions, 'provider' | 'context' | 'icon'>> = {}, ranked = false) {
    if (!this.assets?.leaderboards) throw new Error('Leaderboard resources are not prepared');
    const parent = this.dialog && (this.dialog.classList.contains('native-mapmaker') || this.dialog.classList.contains('native-events') || this.dialog.classList.contains('native-ranked')) ? this.dialog : null;
    const previousScreen = document.body.dataset.screen;
    if (parent) {
      if (parent.classList.contains('native-ranked')) this.rankedView?.setPaused(true);
      this.infoParent = parent; this.infoFocus = document.activeElement as HTMLElement;
      const dialog = document.createElement('dialog'); dialog.className = 'native-page native-leaderboards'; dialog.setAttribute('aria-label', 'Leaderboards');
      dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
      this.root.append(dialog); this.dialog = dialog; dialog.showModal();
    } else this.nativePage('', 'leaderboards');
    this.leaderboardsPreviousScreen = previousScreen;
    this.leaderboardsDialog = this.dialog;
    try {
      const callbacks = {
        close: () => this.back(),
        home: () => { this.closeLeaderboards(); this.close(); },
      };
      this.leaderboardsView = ranked ? new NativeRankedLeaderboardsView(this.dialog!, { assets: this.assets, name: () => this.store.value.name, ...callbacks }) : new NativeLeaderboardsView(this.dialog!, {
        native: this.assets.leaderboards, texts: this.assets.texts, backdrop: () => this.assets!.backdrop(),
        heroes: { native: this.assets.interfaceCorrections!, roster: this.data.roster, portraits: this.assets.battlelogData!.portraits },
        hero: this.data.roster.find(row => row.id === this.store.value.selected)?.character.Name ?? null, ...input,
        close: () => this.back(), home: () => {
          if (this.infoParent?.classList.contains('native-mapmaker')) this.onAction('mapmaker-leave', '');
          else if (this.infoParent?.matches('.native-events, .native-ranked')) { this.closeLeaderboards(); this.close(); }
          else this.closeLeaderboards();
        },
      });
      document.body.dataset.screen = 'leaderboards'; this.leaderboardsView.focus();
    } catch (error) { this.closeLeaderboards(); throw error; }
  }

  leaderboardLoadFailure(message: string) {
    if (this.mapMakerView && this.dialog?.classList.contains('native-mapmaker')) this.mapMakerView.leaderboardFailure(message);
    else this.nativeNotice('COULD NOT LOAD', message, { label: 'RETRY', action: this.dialog?.classList.contains('native-ranked') ? 'ranked-leaderboards' : 'leaderboards' });
  }

  private closeLeaderboards() {
    const parent = this.infoParent, previous = this.leaderboardsPreviousScreen;
    this.leaderboardsView?.dispose(); this.leaderboardsView = null;
    this.leaderboardsDialog?.close(); this.leaderboardsDialog?.remove(); this.leaderboardsDialog = null;
    this.leaderboardsPreviousScreen = undefined;
    if (parent) {
      this.dialog = parent; this.infoParent = null;
      if (parent.classList.contains('native-ranked')) this.rankedView?.setPaused(false);
      if (parent.classList.contains('native-events')) this.refreshModes();
      const focus = this.infoFocus?.isConnected ? this.infoFocus : parent.querySelector<HTMLElement>('[data-action="mapmaker:leaderboards"],[data-action="leaderboards"],[data-action="ranked-leaderboards"]');
      focus?.focus({ preventScroll: true }); this.infoFocus = null;
    } else this.close();
    if (previous) document.body.dataset.screen = previous;
  }
  private homeResourcePopover: HomeResourcePopover | null = null;
  private readonly abort = new AbortController();
  onAction: (action: string, value: string) => void = () => {};
  onCloseBrawler = () => {};
  onCloseProfile = () => {};
  onRewardSound: (name: string) => void = () => {};
  onIntroSound:(name:string)=>void=()=>{};
  onClawSound: (name: string) => ClawSound | undefined = () => undefined;
  clawModels: ModelLibrary | null = null;
  combatIntro:CombatIntroView|null=null;
  private clearCombatIntro(){this.combatIntro?.dispose();this.combatIntro=null;}
  beginCombatIntro(match:Match){
    this.clearCombatIntro();this.close();
    if(!this.assets?.combatIntro)throw new Error('Introduction assets are not prepared');
    document.querySelector('#native-result-background')?.remove();
    this.root.innerHTML='<section class="native-battle-intro" aria-label="Battle introduction"></section>';
    this.combatIntro=new CombatIntroView(this.root.querySelector<HTMLElement>('.native-battle-intro')!,this.assets.combatIntro,this.assets,match,name=>this.onIntroSound(name));
    document.body.dataset.screen='match-intro';
  }
  onResultsLayout: (slots: ResultActorSlot[]) => void = () => {};
  private resultContext: { result: MatchResult; brawler: BrawlerData; fighters: Fighter[]; stage: ResultStage; stats: boolean } | null = null;
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  private busyMessage = '';
  private busyOwner: HTMLElement | null = null;
  private busyFocus = false;
  busy(message?: string, focusCancel = false) {
    const panel = this.root.querySelector<HTMLElement>('.asset-loading');
    if (!message) {
      if (this.busyTimer !== null) clearTimeout(this.busyTimer);
      this.busyTimer = null; this.busyOwner = null; this.busyMessage = ''; this.busyFocus = false;
      panel?.remove(); return;
    }
    this.busyMessage = message; this.busyFocus ||= focusCancel;
    if (panel) { panel.querySelector('h2')!.textContent = message; return; }
    const owner = this.dialog ?? this.root;
    if (this.busyTimer !== null && this.busyOwner === owner) return;
    if (this.busyTimer !== null) clearTimeout(this.busyTimer);
    this.busyOwner = owner;
    this.busyTimer = setTimeout(() => {
      this.busyTimer = null;
      if (!owner.isConnected || owner !== (this.dialog ?? this.root)) return;
      const loading = document.createElement('div');
      loading.className = 'asset-loading'; loading.setAttribute('role', 'status');
      loading.innerHTML = `<div><h2>${escape(this.busyMessage)}</h2><span class="asset-loading-spinner"></span><button class="blue-button" data-action="cancel-load">BACK</button></div>`;
      owner.append(loading);
      if (this.busyFocus) loading.querySelector<HTMLElement>('[data-action="cancel-load"]')?.focus();
    }, 120);
  }

  cancelLoading() {
    this.busy();
    if (this.passScreenView && !this.infoParent) { this.passScreenView.render(); this.passScreenView.focusInformation(); }
  }

  loadFailure(message: string) { this.nativeNotice('COULD NOT LOAD', message); }
  matchSaveFailure() {
    this.nativeNotice('COULD NOT SAVE', 'The match could not be saved. Trophies and history were not changed.');
  }
  private dialog: HTMLDialogElement | null = null;
  private infoParent: HTMLDialogElement | null = null;
  private infoFocus: HTMLElement | null = null;
  private previousFocus: HTMLElement | null = null;
  private lastEvent = 0;
  private floating: { element: HTMLElement; expires: number }[] = [];
  private combatHud: CombatHudView | null = null;
  private trainingHud: TrainingHudView | null = null;
  private trainingControls: NativeTrainingControlsView | null = null;
  private clearTrainingHud() {
    this.trainingHud?.dispose(); this.trainingHud = null;
    this.trainingControls?.dispose(); this.trainingControls = null;
  }
  private combatControls: CombatControlsView | null = null;
  private brawlerTryPopoverOpen = false;
  private collectionClass = '';
  private collectionSort: CatalogueCollectionSort = 2;
  private collectionSortOverlay: HTMLDivElement | null = null;
  private collectionSortLoad: object | null = null;
  private collectionArtworkObserver: IntersectionObserver | null = null;
  private collectionDefinitions: NativeDefinitionPool | null = null;
  get mainSceneCover() {
    return this.dialog?.open && this.dialog.matches('.native-collection, .native-profile-favorites, .native-settings, .native-events, .native-ranked, .native-trophies, .native-reward, .native-mapmaker, .native-leaderboards') ? this.dialog : null;
  }
  get heroBrawlerId() {
    const surface = this.dialog?.classList.contains('native-brawler-detail') ? this.dialog : this.infoParent;
    return surface?.classList.contains('native-brawler-detail') ? surface.dataset.brawler : undefined;
  }
  private historyTimer: number | null = null;
  private nameStep: 1 | 2 | 3 = 1;
  private nameCandidate = '';
  private profileCanvas: HTMLCanvasElement | null = null;
  private profileExpanded = false;
  private friendsTab: FriendsTab = 1;
  private friendError = '';
  private socialDraft: SocialPreferences | null = null;
  private socialSettingsRequest: object | null = null;
  private navigationFrame = 0;
  private navigationAnimation: number | null = null;
  private navigationClosing = false;
  private teamJoinOptions = false;
  private teamCodeStatus = '';
  private trophyView: TrophyRoadView | null = null;
  private recordsView: RecordsView | null = null;
  get recordsOwner(): object | null { return !this.infoParent && this.dialog?.classList.contains('native-trophies') ? this.trophyView : null; }
  private clubView: ClubView | null = null;
  private buffiesView: BuffiesView | null = null;
  private recruitRoadView: RecruitRoadView | null = null;
  private lobbyFeedView: NativeLobbyFeedView | null = null;
  private passInformationView: ReturnType<typeof nativePassInformation> | null = null;
  private passScreenView: NativePassScreenView | null = null;
  get passInformationOwner(): object | null {
    return !this.infoParent && this.dialog?.classList.contains('native-pass-screen') ? this.passScreenView?.informationToken ?? null : null;
  }
  private trophyClaiming = false;
  private rewardView: RewardView | null = null;
  private rewardContinuing = false;
  private nativeRewardContext: { key: string; index: number } | null = null;
  private starrOpeningView: StarrOpeningView | null = null;
  get starrOpeningDiagnostics() { return this.starrOpeningView?.diagnostics ?? null; }
  starrDrop(options: StarrOpeningOptions, complete: () => void) {
    if (!this.assets?.starrOpening) throw new Error('Starr opening assets are not prepared');
    if (this.infoParent || this.starrOpeningView) throw new Error('Another nested presentation is open');
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-starr-opening';
    dialog.setAttribute('aria-label', 'Starr Drop'); dialog.innerHTML = '<div class="native-starr-stage"></div>';
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog;
    if (!this.dialog) this.previousFocus = this.infoFocus;
    this.dialog = dialog; this.root.append(dialog); dialog.showModal();
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    try {
      this.starrOpeningView = new StarrOpeningView(dialog.querySelector<HTMLElement>('.native-starr-stage')!, this.assets, options,
        () => { this.back(); complete(); }, error => { this.back(); this.loadFailure(error.message); }, name => this.onRewardSound(name));
      this.starrOpeningView.focus();
    } catch (error) { this.back(); throw error; }
  }
  private shopTab: ShopTab = 'Season';
  private catalogueEntries: Awaited<ReturnType<typeof loadNativeShopCatalogue>> | null = null;
  private cataloguePending: Promise<Awaited<ReturnType<typeof loadNativeShopCatalogue>>> | null = null;
  private catalogueState = createNativeShopCatalogueState();
  private catalogueDispose: (()=>void) | null = null;
  private shopNotice: { title: string; message: string } | null = null;
  private shopLogicalScroll = 0;
  private shopPassState: NativeState | null = null;
  private shopPassPortraitLease: { dispose(): void } | null = null;
  private shopPassPortraitRequest: Promise<void> | null = null;
  private shopPassPortraitEpoch = 0;
  private shopPassMotion: NativeMotionPlayer | null = null;
  private shopBackgroundView: ShopBackgroundView | null = null;

  constructor(readonly root: HTMLElement, readonly store: ProfileStore, readonly data: GameData, readonly portraits: Map<string, string>, readonly native: NativeUI | null = null, readonly assets: NativeAssets | null = null) {
    window.addEventListener('resize', () => this.refreshLoading(), { signal: this.abort.signal });
    root.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
      const brawlerSurface = this.brawlerSurface();
      if (this.brawlerTryPopoverOpen && brawlerSurface && brawlerSurface.contains(event.target as Node)
        && !(event.target as Element).closest('[data-native-path*="try_bubble"], [data-action="toggle-try-popover"], [data-action="practice-brawler"], [data-action="training-brawler"]')) {
        this.setBrawlerTryPopover(false);
      }
      if (!button || button.hasAttribute('disabled')) return;
      const action = button.dataset.action!;
      if (openProjectLink(action)) { this.onAction('ui-click', ''); return; }
      if (action === 'close') this.back();
      else if (action.startsWith('home-resource:') && this.assets && isHomeResource(action.slice(14))) {
        this.onAction('ui-click', '');
        this.homeResourcePopover ??= new HomeResourcePopover(this.root, this.assets, name => this.onAction('navigation-sound', name), error => this.loadFailure(error.message));
        void this.homeResourcePopover.toggle(action.slice(14) as import('../lobby/home-resource-popover').HomeResource, button);
      }
      else if (action === 'reward-continue') void this.continueReward();
      else if (action === 'trophy-map' || action === 'trophy-road') { if(this.trophyView){this.trophyView.map=action==='trophy-map';this.trophyView.render();} }
      else if (action === 'trophy-quick:left' || action === 'trophy-quick:right') { this.onAction('ui-click','');this.trophyView?.quickJump(action==='trophy-quick:left'?'left':'right'); }
      else if (action.startsWith('trophy-reward:')) void this.collectTrophyReward(Number(action.slice(14)));
      else if (action === 'trophy-video') this.trophyMessage('WATCH', 'The introduction video is unavailable.');
      else if (action === 'trophy-records') this.onAction('trophy-records', '');
      else if (action.startsWith('shop-tab:') && this.assets?.shop && this.dialog) {
        const tab = action.slice(9) as ShopTab;
        if (SHOP_TABS.includes(tab)) {
          this.shopTab = tab; this.shopLogicalScroll = 0;
          this.renderShop(this.dialog, true);
          this.syncShopPassMotion(this.dialog);
          if (tab === 'Season') this.loadShopPassPortraits();
        }
        this.onAction('ui-click', '');
      }
      else if (action === 'shop-offer:pass' && this.assets?.shop) {
        this.onAction('pass','');
      }
      else if (action.startsWith('shop-pack:') && this.assets?.shop) {
        if (action.startsWith('shop-pack:coin:')) {
          const index = action.slice('shop-pack:coin:'.length);
          const pack = /^\d+$/.test(index) ? this.assets.shop.data.coinPacks?.[Number(index)] : undefined;
          if (pack) this.shopMessage(this.assets.shop.bindings.text('TID_SHOP_HERO_LVL_UP_MATERIAL_PACKS'),
            `${pack.coins} Coins\nGem price: ${pack.gems}\nResource pack`);
        } else {
          const pack = this.assets.shop.data.gemPacks.find(row => row.Name === action.slice(10));
          if (pack) this.shopMessage(this.assets.shop.bindings.text(pack.TID), `${pack.Diamonds} Gems\nArena resource bundle`);
        }
      }
      else if (action === 'shop-info:creator' && this.assets?.shop) {
        this.shopMessage(this.assets.shop.bindings.text('TID_SUPPORT_CREATOR_SHOP_TITLE'), 'This client is not connected to Support a Creator and does not process real-money purchases.');
      }
      else if (action.startsWith('friends-tab:')) {
        const tab = Number(action.slice(12));
        if ([1, 2, 3].includes(tab) && this.assets && this.dialog) {
          this.friendsTab = tab as FriendsTab;
          this.dialog.innerHTML = nativeFriends(this.assets, this.store, this.friendsTab);
          this.dialog.querySelector<HTMLElement>(`[data-action="friends-tab:${tab}"]`)?.focus();
          this.onAction('ui-click', '');
        }
      }
      else if (action === 'friend-add') { this.friendInput(); this.onAction('ui-click', ''); }
      else if ((action.startsWith('friend-add:')||action.startsWith('friend-accept:')||action.startsWith('friend-reject:')||action.startsWith('friend-invite:')||action.startsWith('team-invite:'))&&this.assets&&this.dialog) {
        const saved = action.startsWith('friend-reject:') ? localSocial.declineFriendRequest(action.slice(action.indexOf(':') + 1))
          : action.startsWith('friend-add:') || action.startsWith('friend-accept:') ? localSocial.addFriend(action.slice(action.indexOf(':') + 1))
          : localSocial.inviteFriend(action.slice(action.indexOf(':') + 1));
        if (!saved) { this.trophyMessage('COULD NOT SAVE', 'Could not save this change. Please try again.'); return; }
        this.dialog.innerHTML=this.dialog.classList.contains('native-team')?nativeTeam(this.assets,this.navigationFrame,this.teamJoinOptions):nativeFriends(this.assets,this.store,this.friendsTab);
        [...this.dialog.querySelectorAll<HTMLElement>('[data-action]')].find(node=>node.dataset.action===action)?.focus({preventScroll:true});
      }
      else if (action === 'friend-submit') { this.submitFriend(); this.onAction('ui-click', ''); }
      else if (action === 'social-settings') void this.socialSettings();
      else if (action.startsWith('settings-unavailable:')) {
        const key = action.slice('settings-unavailable:'.length);
        this.trophyMessage(button.textContent?.trim() || this.assets?.texts.TID_SETTINGS_TITLE || 'SETTINGS', SETTINGS_INFORMATION[key] ?? 'Your arena profile is saved on this device.');
        this.dialog?.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
      }
      else if (action === 'team-code') this.teamCodeInput();
      else if (action === 'team-code-submit') this.submitTeamCode();
      else if (action === 'social-confirm' && this.socialDraft) {
        if (this.store.saveSocialPreferences(this.socialDraft)) this.back();
        else if (this.dialog) {
          this.dialog.querySelector('[data-social-save-error]')?.remove();
          const status = document.createElement('output');
          status.dataset.socialSaveError = ''; status.className = 'native-code-status'; status.setAttribute('role', 'alert');
          status.textContent = 'Could not save these settings. Please try again.';
          this.dialog.append(status);
        }
      }
      else if (action === 'team-join-options' && this.assets && this.dialog) {
        this.teamJoinOptions = !this.teamJoinOptions; this.stopNavigationAnimation();
        this.navigationFrame = navigationTimeline(this.assets, 'team').open;
        this.dialog.innerHTML = nativeTeam(this.assets, this.navigationFrame, this.teamJoinOptions);
      }
      else if (action.startsWith('social-choice:') && this.socialDraft && this.assets && this.dialog) {
        const [, key, value] = action.split(':'), choice = Number(value);
        if ((key === 'muteFriends' || key === 'muteRecent') && (choice === 0 || choice === 1 || choice === 2)) {
          this.socialDraft[key] = this.socialDraft[key] === choice ? -1 : choice;
          this.dialog.innerHTML = nativeSocialSettings(this.assets, this.socialDraft);
          this.dialog.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus();
        }
      }
      else if (action.startsWith('social-toggle:')) {
        const key = action.slice(14);
        if ((key === 'blockFriendRequests' || key === 'muteChat') && this.socialDraft && this.assets && this.dialog) {
            this.socialDraft[key] = !this.socialDraft[key];
            this.dialog.innerHTML = nativeSocialSettings(this.assets, this.socialDraft);
            this.dialog.querySelector<HTMLElement>(`[data-action="${action}"]`)?.focus();
          this.onAction('ui-click', '');
        }
      }
      else if (action === 'profile-name') this.profileName();
      else if (action === 'profile-name-next') this.advanceName();
      else if (action === 'profile-favorite') this.onAction(action, '');
      else if (action === 'profile-expand') { this.profileExpanded = !this.profileExpanded; this.profile(); }
      else if (action === 'brawler-stats') this.brawlerInformation();
      else if (action === 'toggle-try-popover') this.setBrawlerTryPopover(!this.brawlerTryPopoverOpen);
      else if (action === 'practice-brawler' || action === 'training-brawler') {
        const id = this.brawlerSurface()?.dataset.brawler;
        if (id) { this.setBrawlerTryPopover(false); this.onAction(action, id); }
      }
      else if (action === 'result-proceed' && this.resultContext) {
        this.onAction('result-transition', '');
        const { result, brawler, fighters } = this.resultContext;
        this.results(result, brawler, fighters, 'player');
      }
      else if (action === 'result-stats' && this.resultContext) {
        this.onAction('ui-click', '');
        const { result, brawler, fighters, stage, stats } = this.resultContext;
        this.results(result, brawler, fighters, stage, !stats);
      }
      else if (action === 'sort-brawlers') {
        if (!this.dismissCollectionSort()) void this.openCollectionSort();
      }
      else if (action === 'collection-sort-dismiss') this.dismissCollectionSort();
      else if (action === 'collection-sort-choice') this.selectCollectionSort(Number(button.dataset.value));
      else if (action === 'reset-brawler-search') {
        const input = this.root.querySelector<HTMLInputElement>('#brawler-search');
        if (input) { input.value = ''; this.filterCollection(); input.focus(); }
      }
      else if (action === 'toggle-collection-quests' || action === 'toggle-collection-favorites') {
        if (this.dialog?.classList.contains('native-collection') && !this.dialog.classList.contains('native-profile-favorites')) {
          const preference = action === 'toggle-collection-quests' ? 'questsEnabled' : 'favoritesEnabled';
          const oldValue = this.store.value.collectionPreferences[preference];
          this.store.value.collectionPreferences[preference] = !oldValue;
          if (!this.store.save()) this.store.value.collectionPreferences[preference] = oldValue;
          else { this.onAction('ui-click', ''); this.refreshCollection(); }
        }
      }
      else if (action === 'toggle-collection-favorite') this.toggleCollectionFavorite();
      else if (action.startsWith('class:')) {
        const selected = action.slice(6);
        this.collectionClass = this.collectionClass === selected ? '' : selected;
        const categories = this.root.querySelector('.native-collection-categories');
        if (categories && this.assets) {
          categories.innerHTML = collectionCategories(this.assets, this.collectionClass);
          [...categories.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action)?.focus({ preventScroll: true });
        }
        this.filterCollection();
      }
      else if (action === 'select-current' || action === 'try-current') this.onAction(action === 'select-current' ? 'select' : 'try-brawler', this.dialog?.dataset.brawler ?? '');
      else this.onAction(action, button.dataset.value ?? '');
    }, { signal: this.abort.signal });
    root.addEventListener('input', event => {
      const target = event.target as HTMLInputElement;
      if (target.classList.contains('native-settings-range') && target.dataset.setting) {
        this.onAction(`setting:${target.dataset.setting}`, target.value);
        this.refreshSettingsAudio();
        return;
      }
      if (target.id === 'player-name') { target.setCustomValidity(''); return; }
      if (target.id !== 'brawler-search') return;
      this.filterCollection();
    }, { signal: this.abort.signal });
    root.addEventListener('scroll', event => {
      const area = event.target as HTMLElement;
      if (!area.isConnected || !area.classList?.contains('native-shop-scroll')) return;
      const scale = Number(area.closest('dialog')?.style.getPropertyValue('--ui-scale'));
      if (scale > 0) this.shopLogicalScroll = area.scrollLeft / scale;
    }, { capture: true, signal: this.abort.signal });
    root.addEventListener('change', event => {
      const target = event.target as HTMLInputElement;
      if (target.dataset.setting && !target.classList.contains('native-settings-range')) this.onAction(`setting:${target.dataset.setting}`, target.type === 'checkbox' ? String(target.checked) : target.value);
    }, { signal: this.abort.signal });
    root.addEventListener('keydown', event => {
      const button = (event.target as Element).closest('[data-action]');
      if (!button || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, { signal: this.abort.signal });
    root.addEventListener('submit', event => {
      const form = event.target as HTMLFormElement;
      if (form.id === 'team-code-form') { event.preventDefault(); this.submitTeamCode(); return; }
      if (form.id === 'friend-form') { event.preventDefault(); this.submitFriend(); return; }
      if (form.id === 'profile-form') {
        event.preventDefault();
        this.advanceName();
      }
    }, { signal: this.abort.signal });
  }

  private filterCollection() {
    const query = this.root.querySelector<HTMLInputElement>('#brawler-search')?.value.trim().toLowerCase() ?? '';
    const selectedClass = this.dialog?.classList.contains('native-profile-favorites') ? '' : this.collectionClass;
    const cards = [...this.root.querySelectorAll<HTMLElement>('[data-brawler-name]')];
    cards.forEach(card => { card.hidden = !(card.dataset.brawlerName!.includes(query) || card.dataset.value!.includes(query)) || !!selectedClass && card.dataset.brawlerClass !== selectedClass; });
    const sectionHeader = this.dialog?.querySelector<HTMLElement>('.native-collection-section-header');
    if (sectionHeader) syncCollectionSectionHeader(sectionHeader, cards.filter(card => !card.hidden).length);
    const empty = this.root.querySelector<HTMLElement>('.collection-empty');
    if (empty) empty.hidden = cards.some(card => !card.hidden);
  }

  loading(progress: number, message = 'Loading brawlers…') {
    this.loadingContext = { progress, message };
    const display = this.loadingProgress.update(progress, 100);
    const gpuArtwork = this.loadingArtwork?.active === true;
    const presentation = `${display.frame}/${display.percent}/${message}/${innerWidth}/${innerHeight}/${devicePixelRatio}/${gpuArtwork}`;
    if (this.loadingPresentation === presentation && this.root.querySelector('.loading-screen')) return;
    this.loadingPresentation = presentation;
    if (this.assets) {
      this.root.innerHTML = `<section class="loading-screen native-loading" aria-label="${escape(message)}">${nativeLoading(this.assets, progress, innerWidth, innerHeight, this.loadingProgress, gpuArtwork)}</section>`;
      if (gpuArtwork) this.loadingArtwork!.mount(this.root.querySelector<HTMLElement>('.native-loading')!);
      return;
    }
    progress = display.percent;
    this.root.innerHTML = `<section class="loading-screen"><div class="wordmark"><span>BRAWL</span><strong>STARS</strong>${icon('skull')}</div><div class="load-bottom"><h1>${escape(message)}</h1><div class="loading-track"><i style="width:${progress}%"></i><b>${Math.round(progress)}%</b></div><p>${LOADING_TIPS[Math.floor(progress / 26) % LOADING_TIPS.length]}</p></div></section>`;
  }

  lobby(arena: Arena, friendly?: FriendlyRoom) {
    this.localFriendlyRoom = friendly ?? null;
    this.clearCombatIntro();
    this.combatControls?.dispose(); this.combatControls = null;
    this.combatHud?.dispose(); this.combatHud = null;
    this.clearTrainingHud();
    document.querySelector('#native-result-background')?.remove();
    this.resultContext = null;
    this.close();
    if (!this.assets) throw new Error('Native lobby assets are not loaded');
    this.root.innerHTML = `<section class="native-home lobby-screen${friendly ? ' native-friendly' : ''}"${friendly ? ' aria-label="Friendly Battle"' : ''}>${friendly ? nativeFriendly(this.assets, this.store, this.data, friendly) : nativeHome(this.assets, this.store, this.data, arena)}</section>`;
    document.body.dataset.screen = friendly ? 'friendly' : 'lobby';
  }

  updateHomeTrophyRewards() {
    const home = this.root.querySelector('.native-home:not(.native-friendly)');
    if (!home || !this.assets) return;
    for (const [path, fragment] of homeTrophyRewardBindings(this.assets, this.store).fragments) {
      const target = home.querySelector(`[data-native-path="${path}"]`);
      if (target) target.innerHTML = fragment;
    }
  }

  private modal(title: string, body: string, wide = false) {
    this.close();
    this.previousFocus = document.activeElement as HTMLElement;
    const dialog = document.createElement('dialog');
    dialog.className = `game-dialog ${wide ? 'wide' : ''}`;
    dialog.innerHTML = `<div class="dialog-header"><h1>${title}</h1><button class="close-button" data-action="close" aria-label="Close">${icon('close')}</button></div><div class="dialog-body">${body}</div>`;
    dialog.addEventListener('click', event => { if (event.target === dialog) this.close(); });
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.root.append(dialog);
    this.dialog = dialog;
    dialog.showModal();
  }

  private nativePage(content: string, kind: string) {
    this.close();
    this.previousFocus = document.activeElement as HTMLElement;
    const dialog = document.createElement('dialog');
    dialog.className = `native-page native-${kind}`;
    dialog.style.setProperty('--ui-scale', String(viewport().scale));
    dialog.setAttribute('aria-label', kind);
    dialog.innerHTML = content;
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.root.append(dialog); this.dialog = dialog; dialog.showModal();
  }

  back() {
    if (this.brawlerTryPopoverOpen && this.brawlerSurface()) { this.setBrawlerTryPopover(false); return; }
    if (this.skinSelectorView) { this.skinSelectorView.dispose(); this.skinSelectorView = null; }
    if (this.dismissCollectionSort()) return;
    if (this.cancelRankedLoad?.()) return;
    if (this.cancelBrawlerSelectorLoad?.()) return;
    if (this.cancelModeSelectorLoad?.()) return;
    if (this.cancelInboxLoad?.()) return;
    if (this.cancelLeaderboardLoad?.()) return;
    this.inboxView?.dispose(); this.inboxView = null;
    if (this.leaderboardsDialog) { this.closeLeaderboards(); return; }
    if (this.mapMakerView?.back()) return;
    if (!this.dialog && this.localFriendlyRoom && document.body.dataset.screen === 'friendly') { this.onAction('friendly-leave', ''); return; }
    if (!this.infoParent && this.trophyView && this.root.querySelector('.asset-loading')) { this.onAction('cancel-load', ''); return; }
    if (this.recordsView?.back()) return;
    this.recordsView?.dispose(); this.recordsView = null;
    if (!this.infoParent && this.passScreenView && this.root.querySelector('.asset-loading')) { this.onAction('cancel-load', ''); return; }
    this.passInformationView?.dispose(); this.passInformationView = null;
    if (!this.infoParent && this.passScreenView?.back()) return;
    if (this.recruitRoadView?.back()) return;
    if (this.clubView?.back()) return;
    if (this.buffiesView?.back()) return;
    this.starrOpeningView?.dispose(); this.starrOpeningView = null;
    if (this.rewardContinuing) return;
    this.rewardView?.dispose(); this.rewardView = null;
    this.nativeRewardContext = null;
    if (!this.infoParent && this.trophyView?.map) { this.trophyView.map = false; this.trophyView.render(); return; }
    if (this.dialog?.classList.contains('native-profile-name') || this.dialog?.classList.contains('native-profile-favorites')) { this.profile(); return; }
    if (!this.infoParent && this.dialog?.classList.contains('native-brawler-detail') && this.brawlerCollectionReturn) {
      const saved = this.brawlerCollectionReturn;
      this.brawlerCollectionReturn = null;
      this.dialog.close(); this.dialog.remove(); this.dialog = saved.dialog;
      saved.dialog.showModal();
      this.refreshCollection();
      const area = saved.dialog.querySelector('.native-collection-scroll');
      if (area) area.scrollLeft = saved.logicalScroll * viewport().scale;
      [...saved.dialog.querySelectorAll<HTMLElement>('[data-action="inspect-brawler"]')].find(node => node.dataset.value === saved.value)?.focus({ preventScroll: true });
      this.root.querySelector<HTMLElement>('.native-home')?.removeAttribute('hidden');
      this.onCloseBrawler();
      return;
    }
    if (!this.infoParent) {
      if (this.dialog?.classList.contains('native-nav-menu')) { this.animateNavigation('menu', true); return; }
      if (this.dialog?.classList.contains('native-team')) { this.animateNavigation('team', true); return; }
      this.close(); return;
    }
    this.dialog?.close(); this.dialog?.remove(); this.dialog = this.infoParent; this.infoParent = null;
    this.socialDraft = null;
    this.shopNotice = null;
    const focus = this.infoFocus?.isConnected ? this.infoFocus : [...this.dialog!.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === this.infoFocus?.dataset.action && node.dataset.nativePath === this.infoFocus?.dataset.nativePath);
    focus?.focus(); this.infoFocus = null;
  }
  close() {
    this.rankedView?.dispose(); this.rankedView = null;
    this.busy();
    if(this.dialog?.classList.contains('native-shop')){this.catalogueDispose?.();this.catalogueDispose=null;}
    this.brawlerTryPopoverOpen = false;
    this.shopPassMotion?.dispose(); this.shopPassMotion = null;
    this.shopBackgroundView?.dispose(); this.shopBackgroundView = null;
    this.shopPassPortraitEpoch++;
    this.shopPassPortraitLease?.dispose(); this.shopPassPortraitLease = null;
    this.shopPassState = null; this.shopPassPortraitRequest = null;
    this.skinSelectorView?.dispose(); this.skinSelectorView = null;
    this.dismissCollectionSort(false);
    this.cancelRankedLoad?.(); this.cancelRankedLoad = null;
    this.collectionArtworkObserver?.disconnect(); this.collectionArtworkObserver = null;
    this.collectionDefinitions?.dispose(); this.collectionDefinitions = null;
    this.socialSettingsRequest = null;
    this.cancelInboxLoad?.(); this.cancelInboxLoad = null;
    this.inboxView?.dispose(); this.inboxView = null;
    this.cancelLeaderboardLoad?.(); this.cancelLeaderboardLoad = null;
    this.leaderboardsView?.dispose(); this.leaderboardsView = null; this.leaderboardsDialog = null; this.leaderboardsPreviousScreen = undefined;
    this.mapMakerView?.dispose(); this.mapMakerView = null;
    this.recordsView?.dispose(); this.recordsView = null;
    this.passInformationView?.dispose(); this.passInformationView = null;
    this.passScreenView?.dispose(); this.passScreenView = null;
    this.lobbyFeedView?.dispose(); this.lobbyFeedView = null;
    this.homeResourcePopover?.dispose(); this.homeResourcePopover = null;
    this.recruitRoadView?.dispose(); this.recruitRoadView = null;
    this.buffiesView?.dispose(); this.buffiesView = null;
    this.clubView?.dispose(); this.clubView = null;
    this.starrOpeningView?.dispose(); this.starrOpeningView = null;
    this.rewardView?.dispose(); this.rewardView = null;
    this.nativeRewardContext = null;
    this.trophyView?.dispose(); this.trophyView = null;
    this.shopNotice = null;
    this.stopNavigationAnimation(); this.navigationClosing = false; this.socialDraft = null;
    if (this.profileCanvas) { document.body.append(this.profileCanvas); this.profileCanvas = null; this.onCloseProfile(); }
    if (this.historyTimer !== null) { window.clearInterval(this.historyTimer); this.historyTimer = null; }
    const wasBrawler = !!(this.dialog?.dataset.brawler || this.infoParent?.dataset.brawler);
    this.brawlerCollectionReturn?.dialog.close(); this.brawlerCollectionReturn?.dialog.remove(); this.brawlerCollectionReturn = null;
    this.infoParent?.close(); this.infoParent?.remove(); this.infoParent = null; this.infoFocus = null;
    this.root.querySelector<HTMLElement>('.native-home')?.removeAttribute('hidden');
    this.dialog?.close(); this.dialog?.remove(); this.dialog = null;
    this.previousFocus?.focus(); this.previousFocus = null;
    if (wasBrawler) this.onCloseBrawler();
  }
  dispose() { this.catalogueDispose?.();this.catalogueDispose=null;this.loadingArtwork?.dispose(); this.loadingArtwork = null; this.clearCombatIntro();this.combatControls?.dispose(); this.combatControls = null;
    this.combatHud?.dispose(); this.combatHud = null; this.clearTrainingHud(); this.close(); this.abort.abort(); }

  resize(lobbyArena?: Arena) {
    if (this.skinSelectorView && this.infoParent && this.assets) {
      const brawler = this.data.roster.find(row => row.id === this.infoParent!.dataset.brawler);
      if (brawler) this.infoParent.innerHTML = this.brawlerMarkup(brawler);
      this.infoParent.style.setProperty('--ui-scale', String(viewport().scale));
      this.skinSelectorView.render(); return;
    }
    if (this.infoParent?.classList.contains('native-ranked')) this.resizeRanked(this.infoParent);
    if (this.leaderboardsView) { this.mapMakerView?.resize(); this.leaderboardsView.resize(); return; }
    if (this.dialog?.classList.contains('native-event-info') && this.assets) {
      const arena = this.data.maps.find(row => row.Name === this.dialog!.dataset.arena);
      if (arena) this.dialog.innerHTML = nativeEventInfo(this.assets, this.data, arena);
      return;
    }
    if (this.mapMakerView) { this.mapMakerView.resize(); return; }
    const home = this.root.querySelector<HTMLElement>('.native-home');
    if (home && lobbyArena && this.assets) {
      const focusPath = this.previousFocus && home.contains(this.previousFocus) ? this.previousFocus.dataset.nativePath : undefined;
      const activePath = home.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.nativePath : undefined;
      home.innerHTML = this.localFriendlyRoom ? nativeFriendly(this.assets, this.store, this.data, this.localFriendlyRoom) : nativeHome(this.assets, this.store, this.data, lobbyArena);
      if (activePath) [...home.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === activePath)?.focus();
      if (focusPath) this.previousFocus = [...home.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === focusPath) ?? null;
      this.homeResourcePopover?.render();
    }
    if (this.root.querySelector('.asset-loading') || this.busyTimer !== null) return;
    if (this.passInformationView) {
      if (this.infoParent?.classList.contains('native-pass-screen')) this.passScreenView?.render();
      this.passInformationView.resize(); return;
    }
    if (this.infoParent && this.dialog?.classList.contains('native-brawler-info') && this.assets) {
      const active = document.activeElement as HTMLElement;
      const focusPath = active?.dataset.nativePath, focusAction = active?.dataset.action;
      const brawler = this.data.roster.find(b => b.id === this.infoParent!.dataset.brawler)!;
      this.infoParent.innerHTML = this.brawlerMarkup(brawler);
      this.dialog.innerHTML = nativeBrawlerInformation(this.assets, brawler);
      for (const dialog of [this.infoParent, this.dialog]) dialog.style.setProperty('--ui-scale', String(viewport().scale));
      if (focusPath) [...this.dialog.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === focusPath && node.dataset.action === focusAction)?.focus({ preventScroll: true });
      return;
    }
    if (this.resultContext) { const { result, brawler, fighters, stage, stats } = this.resultContext; this.results(result, brawler, fighters, stage, stats); return; }
    if (!this.dialog?.classList.contains('native-page')) return;
    const kind = this.dialog.className;
    if (kind.includes('native-ranked') && this.assets?.rankedTrack) {
      this.resizeRanked(this.dialog);
    }
    else if (kind.includes('native-inbox') && this.inboxView) {
      if (this.infoParent?.classList.contains('native-nav-menu') && this.assets) {
        this.infoParent.style.setProperty('--ui-scale', String(viewport().scale));
        this.infoParent.innerHTML = nativeLobbyMenu(this.assets, this.navigationFrame);
      }
      this.inboxView.resize();
    }
    else if (kind.includes('native-records') && this.recordsView) { this.trophyView?.render(); this.recordsView.render(); }
    else if (kind.includes('native-pass-screen') && this.passScreenView) this.passScreenView.render();
    else if (kind.includes('native-lobby-feed') && this.lobbyFeedView) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.lobbyFeedView.resize();
    }
    else if (kind.includes('native-recruit-road') && this.recruitRoadView) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.recruitRoadView.render();
    }
    else if (kind.includes('native-buffies') && this.buffiesView) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.buffiesView.render();
    }
    else if (kind.includes('native-club') && this.clubView) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.clubView.render();
    }
    else if (kind.includes('native-starr-opening') && this.starrOpeningView) this.starrOpeningView.render();
    else if (kind.includes('native-reward') && this.rewardView) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
      this.dialog.querySelector('[data-reward-background]')!.innerHTML = nativeRewardBackdrop(this.assets!);
      this.rewardView.render(); this.trophyView?.render();
    }
    else if (kind.includes('native-trophies') && this.trophyView) { this.trophyView.render(); }
    else if (kind.includes('native-trophy-notice') && this.assets && this.shopNotice) {
      const focusPath = (document.activeElement as HTMLElement)?.dataset.nativePath;
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeShopNotice(this.assets, this.shopNotice.title, this.shopNotice.message);
      if (focusPath) [...this.dialog.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === focusPath)?.focus({ preventScroll: true });
      if (this.infoParent?.classList.contains('native-settings')) {
        this.infoParent.style.setProperty('--ui-scale', String(viewport().scale));
        this.infoParent.innerHTML = settingsScreen(this.assets, this.store);
      }
      this.trophyView?.render();
    }
    else if (kind.includes('native-shop-notice') && this.assets && this.shopNotice) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeShopNotice(this.assets, this.shopNotice.title, this.shopNotice.message);
      if (this.infoParent) this.resizeShop(this.infoParent);
    }
    else if (kind.includes('native-shop') && this.assets?.shop) this.resizeShop(this.dialog);
    else if (kind.includes('native-quests') && this.assets?.quests) {
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeQuests(this.assets, this.store);
    }
    else if (kind.includes('native-nav-menu') && this.assets) { this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeLobbyMenu(this.assets, this.navigationFrame); }
    else if (kind.includes('native-friend-input') && this.assets) {
      const value = this.dialog.querySelector<HTMLInputElement>('#friend-id')?.value ?? '';
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
      this.dialog.innerHTML = nativeFriendInput(this.assets, value, this.friendError);
      if (this.infoParent) { this.infoParent.style.setProperty('--ui-scale', String(viewport().scale)); this.infoParent.innerHTML = nativeFriends(this.assets, this.store, this.friendsTab); }
    }
    else if (kind.includes('native-friends') && this.assets) { this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeFriends(this.assets, this.store, this.friendsTab); }
    else if (kind.includes('native-social-settings') && this.assets && this.socialDraft) {
      const action = (document.activeElement as HTMLElement)?.dataset.action;
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeSocialSettings(this.assets, this.socialDraft);
      if (action) [...this.dialog.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action)?.focus({ preventScroll: true });
      if (this.infoParent) {
        this.infoParent.style.setProperty('--ui-scale', String(viewport().scale));
        this.infoParent.innerHTML = this.infoParent.classList.contains('native-settings')
          ? settingsScreen(this.assets, this.store)
          : nativeTeam(this.assets, navigationTimeline(this.assets, 'team').open, this.teamJoinOptions);
      }
    }
    else if (kind.includes('native-team-code') && this.assets) {
      const value = this.dialog.querySelector<HTMLInputElement>('#team-code')?.value ?? '';
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeTeamCode(this.assets, value, this.teamCodeStatus);
      if (this.infoParent) { this.infoParent.style.setProperty('--ui-scale', String(viewport().scale)); this.infoParent.innerHTML = nativeTeam(this.assets, navigationTimeline(this.assets, 'team').open, this.teamJoinOptions); }
    }
    else if (kind.includes('native-team') && this.assets) { this.dialog.style.setProperty('--ui-scale', String(viewport().scale)); this.dialog.innerHTML = nativeTeam(this.assets, this.navigationFrame, this.teamJoinOptions); }
    else if (kind.includes('native-collection')) {
      this.refreshCollection();
    }
    else if (kind.includes('native-settings') && this.assets) {
      const focused = document.activeElement as HTMLElement;
      const setting = focused?.dataset.setting, path = focused?.dataset.nativePath, action = focused?.dataset.action;
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
      this.dialog.innerHTML = settingsScreen(this.assets, this.store);
      if (setting) this.dialog.querySelector<HTMLElement>(`[data-setting="${setting}"]`)?.focus({ preventScroll: true });
      else if (path) [...this.dialog.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === path && node.dataset.action === action)?.focus({ preventScroll: true });
    }
    else if (kind.includes('native-events')) this.refreshModes();
    else if (kind.includes('native-history')) {
      const oldScale = Number(this.dialog.style.getPropertyValue('--ui-scale'));
      const offset = (this.dialog.querySelector('.native-battlelog-list')?.scrollTop ?? 0) / oldScale;
      this.history();
      const list = this.dialog?.querySelector('.native-battlelog-list');
      if (list) list.scrollTop = offset * viewport().scale;
    }
    else if (kind.includes('native-profile-name')) {
      const value = this.dialog.querySelector<HTMLInputElement>('#player-name')?.value ?? '';
      this.profileName(this.nameStep, this.nameCandidate);
      const input = this.dialog?.querySelector<HTMLInputElement>('#player-name'); if (input) input.value = value;
    }
    else if (kind.includes('native-profile-favorites')) this.refreshCollection();
    else if (kind.includes('native-profile')) {
      const active = document.activeElement as HTMLElement | null;
      const path = active && this.dialog.contains(active) ? active.dataset.nativePath : undefined;
      const action = active && this.dialog.contains(active) ? active.dataset.action : undefined;
      this.profile();
      if (path && action) [...this.dialog.querySelectorAll<HTMLElement>('[data-native-path]')]
        .find(node => node.dataset.nativePath === path && node.dataset.action === action)?.focus({ preventScroll: true });
    }
    else if (this.dialog.dataset.brawler && this.assets) {
      const active = document.activeElement as HTMLElement;
      const focusPath = active?.dataset.nativePath, focusAction = active?.dataset.action;
      const brawler = this.data.roster.find(item => item.id === this.dialog!.dataset.brawler);
      if (!brawler) throw new Error(`Brawler resize identity is unresolved: ${this.dialog.dataset.brawler}`);
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
      this.dialog.innerHTML = this.brawlerMarkup(brawler);
      if (focusPath) [...this.dialog.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === focusPath && node.dataset.action === focusAction)?.focus({ preventScroll: true });
    }
    else this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
  }

  brawlers() {
    if (this.assets) {
      this.collectionLogicalScroll = 0;
      const definitions = new NativeDefinitionPool();
      this.nativePage(collectionScreen(this.assets, this.data, this.store, this.portraits, this.collectionClass, this.localFriendlyRoom?.brawlerId ?? this.store.value.selected, this.collectionSort === 2, true, this.collectionSort, definitions), 'collection');
      this.bindCollectionScroll(definitions); this.filterCollection(); return;
    }
    const selected = this.store.value.selected;
    const cards = this.data.roster.map(b => `<button class="brawler-card ${selected === b.id ? 'selected' : ''}" style="--brawler-color:${BRAWLER_COLORS[b.id]}" data-action="select" data-value="${b.id}" aria-label="Select ${b.name}"><div class="brawler-card-top"><span>${icon('trophy')} ${this.store.value.trophies[b.id] ?? 0}</span><span>POWER 1</span></div><img src="${this.portraits.get(b.id)}" alt="${b.name}"><div class="brawler-card-name">${escape(b.name.toUpperCase())}${selected === b.id ? icon('check') : ''}</div><div class="brawler-card-details">${number(b.character.Hitpoints).toLocaleString('en')} HP <span>â€¢</span> ${number(b.weapon.Damage).toLocaleString('en')} DMG</div></button>`).join('');
    this.modal(`BRAWLERS <span>${this.data.roster.length}/${this.data.roster.length}</span>`, `<p class="dialog-note">Choose your brawler. Every brawler is available at Power 1.</p><div class="brawler-grid">${cards}</div>`, true);
  }

  private collectionSortTrigger() {
    return this.dialog?.querySelector<HTMLElement>('[data-action="sort-brawlers"]') ?? null;
  }

  private dismissCollectionSort(restoreFocus = true) {
    const active = !!this.collectionSortOverlay || !!this.collectionSortLoad;
    this.collectionSortLoad = null;
    this.collectionSortOverlay?.remove(); this.collectionSortOverlay = null;
    const trigger = this.collectionSortTrigger();
    trigger?.setAttribute('aria-expanded', 'false'); trigger?.removeAttribute('aria-busy'); trigger?.removeAttribute('aria-controls');
    if (active && restoreFocus) trigger?.focus({ preventScroll: true });
    return active;
  }

  private async openCollectionSort(focusChoice = String(this.collectionSort), scroll = 0) {
    if (!this.assets || !this.dialog?.matches('.native-collection, .native-profile-favorites')) return;
    const owner = this.dialog, token = {};
    this.collectionSortLoad = token;
    this.collectionSortTrigger()?.setAttribute('aria-busy', 'true');
    try {
      const [native, { renderCurrentCollectionSortPopup }] = await Promise.all([
        this.assets.ensureCollectionSort(), import('../collection/current-collection-sort-popup'),
      ]);
      if (this.dialog !== owner || !owner.isConnected || this.collectionSortLoad !== token) return;
      const trigger = this.collectionSortTrigger();
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect(), parent = owner.getBoundingClientRect();
      const { width, height, scale } = viewport();
      const result = renderCurrentCollectionSortPopup(native, this.assets.texts, this.collectionSort, width, height, {
        left: (rect.left - parent.left) / scale, right: (rect.right - parent.left) / scale,
        top: (rect.top - parent.top) / scale, bottom: (rect.bottom - parent.top) / scale,
      });
      const overlay = document.createElement('div'); overlay.className = 'collection-sort-overlay';
      overlay.innerHTML = `<button type="button" class="collection-sort-dismiss" data-action="collection-sort-dismiss" tabindex="-1" aria-label="Close sorting menu"></button><div class="collection-sort-stage" style="width:${width}px;height:${height}px;transform:scale(${scale})">${result.html}</div>`;
      this.collectionSortOverlay = overlay; this.collectionSortLoad = null;
      owner.append(overlay); trigger.removeAttribute('aria-busy'); trigger.setAttribute('aria-expanded', 'true');
      trigger.setAttribute('aria-controls', 'current-collection-sort-popup');
      overlay.addEventListener('keydown', event => {
        if (event.key === 'Tab') { event.preventDefault(); this.dismissCollectionSort(); return; }
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const rows = [...overlay.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
        const index = rows.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
        rows[next]?.focus({ preventScroll: true }); rows[next]?.scrollIntoView({ block: 'nearest' });
      });
      const rows = overlay.querySelector<HTMLElement>('.current-collection-sort-rows');
      if (rows) rows.scrollTop = scroll;
      const selected = overlay.querySelector<HTMLButtonElement>(`[data-value="${/^\d+$/.test(focusChoice) ? focusChoice : this.collectionSort}"]`);
      selected?.focus({ preventScroll: true });
      if (!scroll) selected?.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (this.dialog === owner && owner.isConnected && this.collectionSortLoad === token) {
        this.dismissCollectionSort();
        this.trophyMessage('COULD NOT LOAD', error instanceof Error ? error.message : String(error));
        this.dialog?.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
      }
    } finally {
      if (this.collectionSortLoad === token) { this.collectionSortLoad = null; this.collectionSortTrigger()?.removeAttribute('aria-busy'); }
    }
  }

  private selectCollectionSort(value: number) {
    if (!this.collectionSortOverlay || !(CURRENT_COLLECTION_SORT_ORDER as readonly number[]).includes(value)) return;
    this.dismissCollectionSort();
    this.onAction('ui-click', '');
    if (!isCatalogueCollectionSort(value)) {
      const label = this.assets?.texts[CURRENT_COLLECTION_SORT_LABELS[value as keyof typeof CURRENT_COLLECTION_SORT_LABELS]] ?? 'SORTING';
      this.trophyMessage(label, 'This sorting option is unavailable for the current collection.');
      this.dialog?.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
      return;
    }
    this.collectionSort = value;
    this.collectionClass = ''; this.collectionLogicalScroll = 0;
    this.refreshCollection();
    this.collectionSortTrigger()?.focus({ preventScroll: true });
  }

  private refreshCollection() {
    if (!this.assets || !this.dialog?.matches('.native-collection, .native-profile-favorites')) return;
    const favorite = this.dialog.classList.contains('native-profile-favorites');
    const selectedId = favorite ? this.store.value.favorite : this.localFriendlyRoom?.brawlerId ?? this.store.value.selected;
    const sort = this.collectionSort;
    const active = document.activeElement as HTMLElement;
    const input = this.dialog.querySelector<HTMLInputElement>('#brawler-search');
    const query = input?.value ?? '', focused = active === input;
    const selection = focused ? [input?.selectionStart, input?.selectionEnd] : null;
    const action = active?.dataset.action, value = active?.dataset.value, path = active?.dataset.nativePath;
    const scroll = this.collectionLogicalScroll;
    const menuOpen = !!this.collectionSortOverlay;
    const menuFocus = menuOpen ? active?.dataset.value : undefined;
    const menuScroll = this.collectionSortOverlay?.querySelector('.current-collection-sort-rows')?.scrollTop ?? 0;
    if (menuOpen) this.dismissCollectionSort(false);
    this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
    const definitions = new NativeDefinitionPool();
    let content = collectionScreen(this.assets, this.data, this.store, this.portraits, favorite ? '' : this.collectionClass, selectedId, sort === 2, true, sort, definitions, !favorite);
    if (favorite) content = content.replaceAll('data-action="inspect-brawler"', 'data-action="profile-favorite-select"');
    this.dialog.innerHTML = content;
    if (favorite) this.dialog.querySelector('[data-native-path="screen_header/button_back"]')?.setAttribute('data-action', 'profile');
    const next = this.dialog.querySelector<HTMLInputElement>('#brawler-search');
    if (next) {
      next.value = query; this.filterCollection();
      if (focused) {
        next.focus({ preventScroll: true });
        if (selection?.[0] != null && selection[1] != null) next.setSelectionRange(selection[0], selection[1]);
      }
    }
    const area = this.dialog.querySelector('.native-collection-scroll');
    if (area) area.scrollLeft = scroll * viewport().scale;
    this.bindCollectionScroll(definitions, selectedId);
    if (!focused && action) [...this.dialog.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action && node.dataset.value === value && node.dataset.nativePath === path)?.focus({ preventScroll: true });
    if (menuOpen) void this.openCollectionSort(menuFocus, menuScroll);
  }

  private bindCollectionScroll(definitions: NativeDefinitionPool, selectedId = this.localFriendlyRoom?.brawlerId ?? this.store.value.selected) {
    this.collectionArtworkObserver?.disconnect(); this.collectionArtworkObserver = null;
    this.collectionDefinitions?.dispose(); this.collectionDefinitions = definitions;
    const area = this.dialog?.querySelector<HTMLElement>('.native-collection-scroll');
    if (!area) return;
    const owner = this.dialog;
    const definitionHost = owner?.querySelector<SVGDefsElement>(`[data-native-definition-pool="${definitions.prefix}"] > defs`);
    if (!definitionHost) throw new Error('Collection definition store is missing');
    const sorting = owner?.querySelector('[data-action="sort-brawlers"]');
    sorting?.setAttribute('aria-haspopup', 'menu'); sorting?.setAttribute('aria-expanded', 'false');
    if (this.collectionSortLoad) sorting?.setAttribute('aria-busy', 'true');
    const hydrate = (card: HTMLElement) => {
      if (card.dataset.cardHydrated === 'true' || !this.assets || !card.isConnected || this.dialog !== owner || this.collectionDefinitions !== definitions) return;
      const brawler = this.data.roster.find(row => row.id === card.dataset.value);
      if (!brawler) return;
      const artwork = nativeBrawlerCard(this.assets, brawler, this.store, this.portraits.get(brawler.id)!, selectedId, definitions);
      const pending = definitions.takePending();
      if (pending) definitionHost.insertAdjacentHTML('beforeend', pending);
      card.innerHTML = artwork;
      card.dataset.cardHydrated = 'true';
    };
    const observer = new IntersectionObserver(entries => {
      if (this.dialog !== owner || this.collectionArtworkObserver !== observer) return;
      for (const entry of entries) {
        const card = entry.target as HTMLElement;
        if (entry.isIntersecting || card === document.activeElement) hydrate(card);
        else if (card.dataset.cardHydrated === 'true') {
          card.replaceChildren(); card.dataset.cardHydrated = 'false';
        }
      }
    }, { root: area, rootMargin: `0px ${Math.ceil((COLLECTION_LAYOUT.tile_width + COLLECTION_LAYOUT.tile_gap_x) * viewport().scale)}px` });
    this.collectionArtworkObserver = observer;
    area.querySelectorAll<HTMLElement>('.source-collection').forEach(card => observer.observe(card));
    area.addEventListener('focusin', event => {
      const card = (event.target as HTMLElement).closest<HTMLElement>('.source-collection');
      if (card) hydrate(card);
    });
    area.addEventListener('scroll', () => {
      if (this.dialog?.contains(area)) {
        const scale = Number(this.dialog.style.getPropertyValue('--ui-scale')) || viewport().scale;
        this.collectionLogicalScroll = area.scrollLeft / scale;
      }
    });
    area.addEventListener('wheel', event => {
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && area.scrollWidth > area.clientWidth) {
        area.scrollLeft += event.deltaY; event.preventDefault();
      }
    }, { passive: false });
    let drag: { x: number; left: number; moved: boolean } | null = null;
    let suppressClick = false;
    area.addEventListener('pointerdown', event => {
      suppressClick = false;
      if (event.pointerType === 'mouse' && event.button === 0) drag = { x: event.clientX, left: area.scrollLeft, moved: false };
    });
    area.addEventListener('pointermove', event => {
      if (!drag || !(event.buttons & 1)) return;
      if (Math.abs(event.clientX - drag.x) > 5) drag.moved = true;
      if (drag.moved) { area.setPointerCapture(event.pointerId); area.scrollLeft = drag.left + drag.x - event.clientX; }
    });
    area.addEventListener('pointerup', () => { suppressClick = !!drag?.moved; drag = null; });
    area.addEventListener('pointercancel', () => { drag = null; suppressClick = false; });
    area.addEventListener('lostpointercapture', () => { drag = null; });
    area.addEventListener('click', event => {
      if (suppressClick && event.detail > 0) { event.preventDefault(); event.stopPropagation(); }
      suppressClick = false;
    }, true);
  }

  private toggleCollectionFavorite() {
    const id = this.dialog?.dataset.brawler;
    if (!id || !this.data.roster.some(brawler => brawler.id === id) || !this.dialog || !this.assets) return;
    const preferences = this.store.value.collectionPreferences;
    const previous = preferences.favoriteBrawlerIds;
    const selected = new Set(previous);
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    preferences.favoriteBrawlerIds = [...selected];
    if (!this.store.save()) { preferences.favoriteBrawlerIds = previous; return; }
    const brawler = this.data.roster.find(row => row.id === id)!;
    const focused = document.activeElement as HTMLElement | null;
    const focusPath = focused?.dataset.nativePath;
    this.dialog.innerHTML = this.brawlerMarkup(brawler);
    if (focusPath) [...this.dialog.querySelectorAll<HTMLElement>('[data-native-path]')]
      .find(node => node.dataset.nativePath === focusPath)?.focus({ preventScroll: true });
    this.onAction('ui-click', '');
  }

  get assetLoadOwner(): object { return this.dialog ?? this.root; }
  brawlerSelectorLoadFailure(message: string, action: 'brawlers' | 'profile-favorite' = 'brawlers') {
    this.nativeNotice('COULD NOT LOAD', message, { label: 'RETRY', action });
  }

  brawler(brawler: BrawlerData) {
    if (!this.assets) return;
    this.brawlerTryPopoverOpen = false;
    const collection = this.dialog?.classList.contains('native-collection') ? this.dialog : null;
    if (collection) {
      const oldScale = Number(collection.style.getPropertyValue('--ui-scale')) || viewport().scale;
      this.brawlerCollectionReturn = { dialog: collection, value: brawler.id, logicalScroll: (collection.querySelector('.native-collection-scroll')?.scrollLeft ?? 0) / oldScale };
      const dialog = document.createElement('dialog');
      dialog.className = 'native-page native-brawler-detail';
      dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.setAttribute('aria-label', 'Brawler detail');
      dialog.innerHTML = this.brawlerMarkup(brawler);
      dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
      this.root.append(dialog); this.dialog = dialog; dialog.showModal();
      collection.close();
    } else if (this.dialog?.classList.contains('native-brawler-detail') && !this.infoParent) {
      this.dialog.innerHTML = this.brawlerMarkup(brawler);
      this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
    } else this.nativePage(this.brawlerMarkup(brawler), 'brawler-detail');
    this.dialog!.dataset.brawler = brawler.id;
    this.root.querySelector<HTMLElement>('.native-home')?.setAttribute('hidden', '');
    this.dialog!.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
  }

  private brawlerMarkup(brawler: BrawlerData) {
    if (!this.assets) throw new Error('Native brawler interface is unavailable');
    return brawlerScreen(this.assets, brawler, this.store, this.brawlerTryPopoverOpen, true);
  }

  private brawlerSurface() {
    if (this.dialog?.classList.contains('native-brawler-detail')) return this.dialog;
    if (this.infoParent?.classList.contains('native-brawler-detail')) return this.infoParent;
    return null;
  }

  private setBrawlerTryPopover(open: boolean) {
    const surface = this.brawlerSurface();
    const id = surface?.dataset.brawler;
    const brawler = id && this.data.roster.find(row => row.id === id);
    if (!surface || !brawler || !this.assets) { this.brawlerTryPopoverOpen = false; return; }
    this.brawlerTryPopoverOpen = open;
    const active = document.activeElement as HTMLElement | null;
    const path = active && surface.contains(active) ? active.dataset.nativePath : undefined;
    const action = active && surface.contains(active) ? active.dataset.action : undefined;
    surface.innerHTML = this.brawlerMarkup(brawler);
    surface.style.setProperty('--ui-scale', String(viewport().scale));
    if (path) [...surface.querySelectorAll<HTMLElement>('[data-native-path]')]
      .find(node => node.dataset.nativePath === path && node.dataset.action === action)?.focus({ preventScroll: true });
  }

  skinSelector(scenes: SelectorAssets, choices: SelectorChoice[], onEquip: (name: string) => void,
    random: { enabled: () => boolean; toggle: () => void; included: (name: string) => boolean; toggleSkin: (name: string) => void }) {
    if (!this.assets || this.infoParent || !this.dialog?.classList.contains('native-brawler-detail'))
      throw new Error('A brawler detail screen is required for the skin selector');
    const brawler = this.data.roster.find(row => row.id === this.dialog!.dataset.brawler);
    if (!brawler) throw new Error('Skin selector brawler is unresolved');
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-skin-selector';
    dialog.setAttribute('aria-label', 'Skins');
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog;
    this.root.append(dialog); this.dialog = dialog;
    try {
      const view = new NativeSkinSelectorView(dialog, this.assets, scenes, brawler.name, choices, onEquip, random);
      this.skinSelectorView = view; dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-selected="true"]')?.focus({ preventScroll: true });
      return view;
    } catch (error) { this.back(); throw error; }
  }

  private brawlerInformation() {
    const brawler = this.data.roster.find(b => b.id === this.dialog?.dataset.brawler);
    if (!brawler || !this.dialog || !this.assets) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'native-page native-brawler-info';
    dialog.setAttribute('aria-label', 'Brawler statistics');
    dialog.style.setProperty('--ui-scale', String(viewport().scale));
    dialog.innerHTML = nativeBrawlerInformation(this.assets, brawler);
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement;
    this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal();
  }

  private noticeContent(title: string, message: string, detail?: { label: string; action: string }) {
    if (!this.assets) throw new Error('Native notice assets are unavailable');
    const { width, height } = viewport();
    const state = this.assets.state(this.assets.ui, 'popup_generic');
    for (const name of ['button_no', 'button_yes', 'button_negative']) state.hidden.add(`popup_generic/${name}`);
    state.text.set('popup_generic/title_txt', title);
    state.text.set('popup_generic/txt', message);
    state.text.set('popup_generic/button_ok/txt', 'OK');
    state.actions.set('popup_generic/button_ok', 'close');
    state.actions.set('popup_generic/button_close', 'close');
    if (detail) {
      state.hidden.add('popup_generic/button_ok');
      state.hidden.delete('popup_generic/button_no'); state.hidden.delete('popup_generic/button_yes');
      state.text.set('popup_generic/button_no/txt', this.assets.texts.TID_CANCEL);
      state.text.set('popup_generic/button_yes/txt', detail.label);
      state.actions.set('popup_generic/button_no', 'close'); state.actions.set('popup_generic/button_yes', detail.action);
    }
    return this.assets.backdrop() + this.assets.ui.renderViewport(width, height, [{ name: 'popup_generic', x: width / 2, y: height / 2 }], state);
  }
  private nativeNotice(title: string, message: string, detail?: { label: string; action: string }) {
    if (!this.assets) { this.modal(escape(title), `<p>${escape(message)}</p>`); return; }
    this.nativePage(this.noticeContent(title, message, detail), 'notice');
  }

  credits() { this.nativeNotice('CREDITS', 'Brawl Stars assets: Supercell.\nLocal web client · Build 70.647.1\nAsset tools: brawl-graphics, sc5-parser, mb-sc-tools.'); }

  localSection(section: string) {
    if (section === 'friends' || section === 'team') { this.navigation(section); return; }
    if(section==='club'){this.onAction('club','');return;}
    const sections: Record<string, [string, string]> = {
      friends: ['FRIENDS', 'Your battles use local bot opponents.\nNo friends are connected.'],
      team: ['TEAM UP', 'Bot teammates join when you start a team event.'],
      club: ['CLUB', 'This profile is not connected to a club.']
    };
    const info = sections[section];
    if (info) this.nativeNotice(...info);
  }

  club() {
    if (!this.assets?.club) throw new Error('Club interface has not loaded');
    this.nativePage('', 'club');
    this.clubView = new ClubView(this.dialog!, this.assets, name => name ? this.onAction('navigation-sound', name) : this.onAction('ui-click', ''));
    this.dialog!.tabIndex = -1; this.dialog!.focus({ preventScroll: true });
  }

  buffies() {
    if (!this.assets?.buffies) throw new Error('Buffies interface has not loaded');
    this.nativePage('', 'buffies');
    this.buffiesView = new BuffiesView(this.dialog!, this.assets, this.store, name => this.onAction('navigation-sound', name), () => this.close(), name => this.onClawSound(name), this.clawModels);
    this.dialog!.tabIndex = -1; this.dialog!.focus({ preventScroll: true });
  }

  recruitRoad() {
    if (!this.assets?.recruitRoad) throw new Error('Recruitment interface has not loaded');
    this.nativePage('', 'recruit-road');
    this.recruitRoadView = new RecruitRoadView(this.dialog!, this.assets, this.store, name => this.onAction('navigation-sound', name));
    this.dialog!.tabIndex = -1; this.dialog!.focus({ preventScroll: true });
  }

  lobbyFeed(route: LobbyFeedRoute, feed: LobbyFeedState = { status: 'absent' }) {
    if (!this.assets?.lobbyFeeds) throw new Error('Lobby feed interface has not loaded');
    const assets = this.assets;
    this.nativePage('', 'lobby-feed');
    this.dialog!.setAttribute('aria-label', route === 'news' ? assets.texts.TID_NEWS_TITLE : assets.texts.TID_ESPORT_TOURNAMENTS_POPUP_TITLE);
    this.lobbyFeedView = new NativeLobbyFeedView(this.dialog!, {
      route, feed,
      category: route==='esports'?'esports':'news',
      close: () => this.close(),
      assets: { scenes: assets.lobbyFeeds!, texts: assets.texts, backdrop: () => assets.backdrop(),
        esportsHeader: () => nativeHeader(assets, assets.texts.TID_ESPORT_TOURNAMENTS_POPUP_TITLE) },
    });
    this.dialog!.querySelector<SVGElement>('[data-action]')?.focus({ preventScroll: true });
  }

  passScreen() {
    if (!this.assets?.passScreen) throw new Error('Pass screen assets have not loaded');
    this.nativePage('', 'pass-screen');
    this.passScreenView = new NativePassScreenView(this.dialog!, this.assets.passScreen, this.assets.texts,
      name => this.onAction('navigation-sound', name), this.assets.passRewards ?? undefined);
    this.dialog!.querySelector<SVGElement>('[data-action="pass-vault-toggle"]')?.focus({ preventScroll: true });
  }

  passInformation() {
    if (!this.assets?.passInformation || !this.dialog || !this.passInformationOwner) throw new Error('Vault information parent is unavailable');
    if (this.dialog.classList.contains('native-pass-screen')) this.passScreenView?.render();
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-pass-information';
    dialog.setAttribute('aria-label', this.assets.texts.TID_VAULT_INFO_POPUP_TITLE);
    dialog.innerHTML = '<div class="native-pass-information-stage" style="position:absolute;inset:0"></div>';
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.root.append(dialog); dialog.showModal();
    try {
      this.passInformationView = nativePassInformation(this.assets.passInformation, this.assets.texts, dialog.querySelector<HTMLElement>('.native-pass-information-stage')!, () => this.back(), name => this.onAction('navigation-sound', name));
      dialog.querySelector<SVGElement>('[data-action]')?.focus({ preventScroll: true });
    } catch (error) { this.back(); throw error; }
  }

  shop() {
    if (!this.assets?.shop) throw new Error('Shop interface has not loaded');
    this.shopLogicalScroll = 0;
    const passState = shopPassBannerState(this.assets.shop.passBanner, this.assets.texts);
    this.nativePage(nativeShop(this.assets, this.shopTab, this.store, passState), 'shop');
    this.shopPassState = passState;
    if (this.dialog) this.syncShopPassMotion(this.dialog);
    if (this.dialog) this.syncShopBackground(this.dialog);
    if (this.dialog) this.populateShopCatalogue(this.dialog);
    this.dialog!.tabIndex = -1; this.dialog!.focus({ preventScroll: true });
    if (this.shopTab === 'Season') this.loadShopPassPortraits();
  }

  quests() {
    if (!this.assets?.quests) throw new Error('Quest interface has not loaded');
    this.nativePage(nativeQuests(this.assets, this.store), 'quests');
  }
  questsLocked() {
    if (!this.assets) throw new Error('Quest localization has not loaded');
    this.nativeNotice(this.assets.texts.TID_QUESTS_TITLE, questAccessMessage(this.assets, this.store));
  }

  private resizeShop(dialog: HTMLDialogElement) {
    if (!this.assets?.shop) return;
    this.renderShop(dialog, true);
  }

  updateShopBackground(now: number, paused: boolean, reduced: boolean) {
    this.shopBackgroundView?.update(now, paused, reduced);
  }

  private syncShopBackground(dialog: HTMLDialogElement) {
    if (!this.assets?.shop || this.shopTab !== 'Season') {
      this.shopBackgroundView?.dispose(); this.shopBackgroundView = null;
      return;
    }
    const host = dialog.querySelector<HTMLElement>('.native-backdrop');
    if (!host) throw new Error('Shop background host is missing');
    if (this.shopBackgroundView) { this.shopBackgroundView.bind(host); return; }
    const source = shopBackgroundForTab(this.shopTab, this.assets.shopBackgroundUI, this.assets.shop.oddities, this.assets.shop.season);
    const scene = this.assets.shop.native;
    this.shopBackgroundView = new ShopBackgroundView(host, source.native.data, source.exportName,
      view => shopBackgroundPlacement(scene, view.width, view.height));
  }

  private syncShopPassMotion(dialog: HTMLDialogElement) {
    const hasPassTimeline = this.shopTab === 'Season' && this.shopPassState?.loops?.has('panel_vault_pass/bp_vault_anim');
    if (!hasPassTimeline) {
      this.shopPassMotion?.dispose(); this.shopPassMotion = null;
      dialog.removeAttribute('data-native-motion-root');
      return;
    }
    if (!this.shopPassPortraitLease) {
      this.shopPassMotion?.dispose(); this.shopPassMotion = null;
      dialog.setAttribute('data-native-motion-root', '');
      return;
    }
    if (!this.shopPassMotion) this.shopPassMotion = new NativeMotionPlayer(dialog, true);
  }

  private renderShop(dialog: HTMLDialogElement, preserveFocus: boolean) {
    this.catalogueDispose?.(); this.catalogueDispose=null;
    if (!this.assets?.shop) return;
    const active = preserveFocus ? document.activeElement as HTMLElement | null : null;
    const focusPath = active?.dataset.nativePath;
    const focusAction = active?.dataset.action;
    const scroll = this.shopLogicalScroll;
    dialog.style.setProperty('--ui-scale', String(viewport().scale));
    dialog.innerHTML = nativeShop(this.assets, this.shopTab, this.store, this.shopPassState ?? undefined);
    this.populateShopCatalogue(dialog);
    this.syncShopBackground(dialog);
    const area = dialog.querySelector('.native-shop-scroll'); if (area) area.scrollLeft = scroll * viewport().scale;
    if (focusPath) {
      const candidate = [...dialog.querySelectorAll<HTMLElement>('[data-native-path]')]
        .find(node => node.dataset.nativePath === focusPath && (!focusAction || node.dataset.action === focusAction));
      candidate?.focus({ preventScroll: true });
    }
  }

  private populateShopCatalogue(dialog:HTMLDialogElement) {
    const tab=this.shopTab;
    if(tab==='Season'||tab==='Currencies')return;
    const container=document.createElement('div');container.className='shop-catalogue-host';
    dialog.querySelector('.native-shop-empty')?.remove();dialog.append(container);
    const draw=()=>{
      if(!this.catalogueEntries||this.dialog!==dialog||this.shopTab!==tab||!dialog.open)return;
      const active=document.activeElement instanceof HTMLInputElement&&container.contains(document.activeElement)?document.activeElement:null;
      const caret=active?.selectionStart;
      const previousScroll=container.querySelector<HTMLElement>('[data-catalogue-scroll]')?.scrollLeft??0;
      container.innerHTML=renderNativeShopCatalogue({entries:this.catalogueEntries,state:this.catalogueState,native:this.assets!.catalogueCards!,price:this.assets!.shop!.native,texts:this.assets!.texts});
      const nextScroll=container.querySelector<HTMLElement>('[data-catalogue-scroll]');if(nextScroll)nextScroll.scrollLeft=previousScroll;
      if(active){const input=container.querySelector<HTMLInputElement>('[data-catalogue-search]');input?.focus({preventScroll:true});input?.setSelectionRange(caret??input.value.length,caret??input.value.length);}
    };
    const bind=()=>{
      if(!this.catalogueEntries||this.dialog!==dialog||this.shopTab!==tab||!dialog.open)return;
      this.catalogueDispose?.();
      this.catalogueState={...this.catalogueState,view:tab==='TimeLimited2'?'collection':'offers'};
      draw();
      this.catalogueDispose=bindNativeShopCatalogue(container,this.catalogueEntries,this.catalogueState,{
        onStateChange:state=>{this.catalogueState=state;draw();},
        onEquip:selection=>this.onAction('catalogue-equip',selection.skinName),
      });
    };
    if(this.catalogueEntries){bind();return;}
    container.innerHTML='<div class="native-shop-empty" role="status">LOADING COLLECTION</div>';
    if(!this.cataloguePending)this.cataloguePending=import('../../platform/profile/equipped-skin').then(({loadSkinCatalogue})=>loadSkinCatalogue()).then(catalogue=>{
      const metadata=Object.fromEntries(catalogue.roster.flatMap(brawler=>brawler.skins.map(skin=>[skin.name,{
        brawlerId:brawler.id,sourceCharacter:brawler.character,rarity:skin.rarity??undefined,
        localizedTitle:skin.tid?this.assets?.texts[skin.tid]??skin.name:skin.name,
      }])));
      return loadNativeShopCatalogue(metadata);
    }).then(entries=>this.catalogueEntries=entries).catch(error=>{this.cataloguePending=null;throw error;});
    void this.cataloguePending.then(bind).catch(error=>{
      if(this.dialog===dialog&&this.shopTab===tab&&dialog.open)container.innerHTML=`<div class="native-shop-empty" role="alert">${escape(error instanceof Error?error.message:String(error))}<button data-action="shop-tab:${tab}">RETRY</button></div>`;
    });
  }

  private loadShopPassPortraits() {
    if (!this.assets?.shop || !this.shopPassState || this.shopPassPortraitRequest) return;
    const epoch = ++this.shopPassPortraitEpoch;
    const native = this.assets.shop.passBanner;
    const state = this.shopPassState;
    this.shopPassPortraitRequest = import('../../render/shop/shop-pass-portraits')
      .then(({ renderShopPassPortraits }) => renderShopPassPortraits(native, state))
      .then(lease => {
        if (epoch !== this.shopPassPortraitEpoch || this.shopPassState !== state) {
          lease.dispose();
          return;
        }
        this.shopPassPortraitLease = lease;
        const shop = this.dialog?.classList.contains('native-shop') ? this.dialog
          : this.infoParent?.classList.contains('native-shop') ? this.infoParent : null;
        if (shop) {
          const banner = shop.querySelector<HTMLElement>('.native-shop-pass-banner');
          if (banner) {
            const active = document.activeElement as HTMLElement | null;
            const hadBannerFocus = !!active && banner.contains(active);
            const focusPath = hadBannerFocus ? active?.dataset.nativePath : undefined;
            const focusAction = hadBannerFocus ? active?.dataset.action : undefined;
            banner.outerHTML = nativeShopPassBanner(this.assets!, state);
            if (hadBannerFocus && focusPath) {
              const replacement = shop.querySelectorAll<HTMLElement>('[data-native-path]');
              [...replacement].find(node => node.dataset.nativePath === focusPath
                && (!focusAction || node.dataset.action === focusAction))?.focus({ preventScroll: true });
            }
          }
          this.syncShopPassMotion(shop);
        }
      })
      .catch(error => {
        if (epoch === this.shopPassPortraitEpoch && this.shopPassState === state) {
          this.shopPassPortraitRequest = null;
          console.error('Shop pass portraits could not be rendered', error);
        }
      });
  }

  private shopMessage(title: string, message: string) {
    if (!this.assets || !this.dialog || this.infoParent) return;
    this.shopNotice = { title, message };
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-shop-notice';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.innerHTML = nativeShopNotice(this.assets, title, message);
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal();
  }

  menu() {
    if (!this.assets) return;
    this.nativePage(nativeLobbyMenu(this.assets, 0), 'nav-menu'); this.animateNavigation('menu');
    this.dialog!.addEventListener('click', event => {
      const target = event.target as Element;
      if (!target.closest('[data-action]') && !target.closest('[data-native-path*="/hamburger_menu/"]')) this.back();
    });
  }

  navigation(section: 'friends' | 'team') {
    if (!this.assets?.navigation) throw new Error('Navigation interface has not loaded');
    if (section === 'friends') this.friendsTab = 1;
    this.teamJoinOptions = false;
    this.nativePage(section === 'friends' ? nativeFriends(this.assets, this.store, this.friendsTab) : nativeTeam(this.assets, 0), section);
    if (section === 'team') this.animateNavigation('team');
  }

  private stopNavigationAnimation() {
    if (this.navigationAnimation !== null) cancelAnimationFrame(this.navigationAnimation);
    this.navigationAnimation = null;
  }

  private animateNavigation(kind: NavigationKind, closing = false) {
    if (!this.assets || !this.dialog || closing && this.navigationClosing) return;
    this.stopNavigationAnimation(); this.navigationClosing = closing;
    const dialog = this.dialog, assets = this.assets, timeline = navigationTimeline(assets, kind);
    const first = closing ? timeline.disappear : timeline.appear, last = closing ? timeline.end : timeline.open, start = performance.now();
    this.onAction('navigation-sound', closing ? 'Menu_Slide_Out' : 'Menu_Slide_In');
    let previous = -1;
    const draw = (now: number) => {
      if (this.dialog !== dialog) { this.navigationAnimation = null; return; }
      const frame = Math.min(last, first + Math.floor(Math.max(0, now - start) * timeline.fps / 1000));
      if (frame !== previous) {
        this.navigationFrame = frame; previous = frame;
        dialog.innerHTML = kind === 'menu' ? nativeLobbyMenu(assets, frame) : nativeTeam(assets, frame, this.teamJoinOptions);
        dialog.dataset.nativeFrame = String(frame);
      }
      if (frame < last) this.navigationAnimation = requestAnimationFrame(draw);
      else {
        this.navigationAnimation = null;
        if (closing) this.close();
        else { dialog.dataset.animation = 'idle'; dialog.tabIndex = -1; dialog.focus({ preventScroll: true }); }
      }
    };
    dialog.dataset.animation = closing ? 'closing' : 'opening'; draw(start);
  }

  private async socialSettings() {
    if (!this.assets || !this.dialog || this.infoParent || this.socialSettingsRequest) return;
    const parent = this.dialog, token = {};
    const focus = document.activeElement as HTMLElement;
    this.socialSettingsRequest = token;
    try {
      await this.assets.ensureNavigation();
      if (this.socialSettingsRequest !== token || this.dialog !== parent || !parent.isConnected || this.infoParent) return;
    } catch (error) {
      if (this.dialog === parent && parent.isConnected && !this.infoParent) {
        this.trophyMessage(this.assets.texts.TID_SETTINGS_MUTE_SETTINGS_BUTTON, error instanceof Error ? error.message : String(error));
        this.dialog?.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
      }
      return;
    } finally { if (this.socialSettingsRequest === token) this.socialSettingsRequest = null; }
    this.stopNavigationAnimation(); this.socialDraft = socialPreferences(this.store.value.social);
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-social-settings';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.innerHTML = nativeSocialSettings(this.assets, this.socialDraft);
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = focus; this.infoParent = parent; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal();
    dialog.tabIndex = -1; dialog.focus({ preventScroll: true });
  }

  private teamCodeInput() {
    if (!this.assets || !this.dialog) return;
    this.stopNavigationAnimation(); this.teamCodeStatus = '';
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-team-code';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.innerHTML = nativeTeamCode(this.assets, '', '');
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal(); dialog.querySelector<HTMLInputElement>('#team-code')?.focus();
  }

  private submitTeamCode() {
    if (!this.assets || !this.dialog?.classList.contains('native-team-code')) return;
    const value = this.dialog.querySelector<HTMLInputElement>('#team-code')?.value ?? '';
    if(!value.trim()){this.dialog.querySelector<HTMLInputElement>('#team-code')?.focus();return;}
    this.teamCodeStatus = 'Team codes require an online team service. Use Friendly Battle to play a local match with bots.';
    this.dialog.innerHTML = nativeTeamCode(this.assets, value, this.teamCodeStatus);
    this.dialog.querySelector<HTMLInputElement>('#team-code')?.focus();
  }

  private friendInput() {
    if (!this.assets?.navigation || !this.dialog) return;
    this.friendError = '';
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-friend-input';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.setAttribute('aria-label', navigationText(this.assets, 'TID_ADD_WITH_PLAYER_ID'));
    dialog.innerHTML = nativeFriendInput(this.assets, '', '');
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal(); dialog.querySelector<HTMLInputElement>('#friend-id')?.focus();
  }

  private submitFriend() {
    if (!this.assets || !this.dialog?.classList.contains('native-friend-input')) return;
    const value = this.dialog.querySelector<HTMLInputElement>('#friend-id')?.value ?? '';
    const matches=localSocial.findPlayer(value);
    if (matches.length === 1 && localSocial.addFriend(matches[0].id)) {
      this.back();
      if (this.dialog) this.dialog.innerHTML = nativeFriends(this.assets, this.store, this.friendsTab);
      return;
    }
    this.friendError = matches.length === 1 ? 'Could not save this friend. Please try again.'
      : navigationText(this.assets, value.trim() ? 'TID_ADD_FRIEND_ERROR_GENERIC' : 'TID_FRIEND_ADD_CODE_INVALID');
    this.dialog.innerHTML = nativeFriendInput(this.assets, value, this.friendError);
    this.dialog.querySelector<HTMLInputElement>('#friend-id')?.focus();
  }

  navigationUnavailable(section: string) {
    if (section === 'brawltv') { void this.brawlTV(); return; }
    if (openProjectLink(`navigation-unavailable:${section}`)) return;
    const labels: Record<string, string> = { leaderboards: 'LEADERBOARDS', brawltv: 'BRAWL TV', inbox: 'INBOX', mapmaker: 'MAP MAKER', scid: 'SUPERCELL ID', support: 'HELP AND SUPPORT', friendly: 'FRIENDLY BATTLE' };
    if (section in labels) this.nativeNotice(labels[section], 'This section is not available in this client yet.');
  }

  private async brawlTV() {
    if (!this.assets) return;
    const owner = this.dialog;
    try {
      const native = await this.assets.ensureLobbyComponents();
      if (owner !== this.dialog) return;
      const root = 'popup_brawltv', state = this.assets.state(native, root), { width, height } = viewport();
      state.text.set(`${root}/popup/title_txt`, this.assets.texts.TID_POPUP_BRAWLTV_TITLE);
      state.text.set(`${root}/info_txt`, this.assets.texts.TID_POPUP_BRAWLTV_TEXT);
      state.text.set(`${root}/ok_button/txt`, this.assets.texts.TID_POPUP_BRAWLTV_BUTTON);
      state.actions.set(`${root}/popup/close_button`, 'close');
      state.actions.set(`${root}/ok_button`, 'brawltv-watch');
      this.nativePage(this.assets.backdrop() + native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state), 'brawltv');
    } catch (error) {
      this.nativeNotice(this.assets.texts.TID_POPUP_BRAWLTV_TITLE, error instanceof Error ? error.message : String(error));
    }
  }

  brawlTVLoadFailure() {
    if (this.assets) this.nativeNotice(this.assets.texts.TID_POPUP_BRAWLTV_TITLE, 'Brawl TV requires a live spectator service. This client runs local bot matches and is not connected to that service.');
  }

  teamCreationUnavailable() { this.onAction('friendly', ''); }

  modes() {
    if (this.assets) {
      if (!this.assets.modeSelector) throw new Error('Mode selector resources are not prepared');
      this.nativePage('', 'events');
      this.refreshModes();
      this.dialog!.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
      return;
    }
    const cards = (Object.entries(MODE_INFO) as [Mode, typeof MODE_INFO[Mode]][]).map(([mode, info]) => `<button class="mode-card ${this.store.value.mode === mode ? 'selected' : ''}" style="--mode-color:${info.color}" data-action="mode" data-value="${mode}"><div class="mode-art">${icon(info.icon)}<span>${info.subtitle}</span></div><h2>${info.name}</h2><p>${info.description}</p>${this.store.value.mode === mode ? `<span class="selected-badge">${icon('check')} SELECTED</span>` : ''}</button>`).join('');
    const maps = this.data.maps.filter(m => m.GameModeVariation === this.store.value.mode).map(m => `<button class="map-card ${this.store.value.arena === m.Name ? 'selected' : ''}" data-action="arena" data-value="${escape(m.Name)}"><span class="map-mini">${this.mapPreview(m)}</span><b>${escape(m.displayName)}</b>${this.store.value.arena === m.Name ? icon('check') : ''}</button>`).join('');
    this.modal('CHOOSE EVENT', `<div class="mode-grid">${cards}</div><h2 class="section-label">MAPS</h2><div class="map-grid">${maps}</div>`, true);
  }

  get modeSelectorOwner(): object { return this.dialog ?? this.root; }

  modeSelectorLoadFailure(message: string) {
    this.nativeNotice('COULD NOT LOAD', message, { label: 'RETRY', action: 'modes' });
  }

  private refreshModes() {
    if (!this.assets || !this.dialog?.classList.contains('native-events')) return;
    const previous = this.dialog.querySelector<HTMLElement>('.mode-selector-scroll');
    const oldScale = Number(this.dialog.style.getPropertyValue('--ui-scale')) || viewport().scale;
    const scroll = (previous?.scrollLeft ?? 0) / oldScale;
    const active = document.activeElement as HTMLElement;
    const action = active?.dataset.action, value = active?.dataset.value, path = active?.dataset.nativePath;
    this.dialog.style.setProperty('--ui-scale', String(viewport().scale));
    this.dialog.innerHTML = nativeModeSelector(this.assets, this.data, this.store, this.localFriendlyRoom?.arenaName);
    const next = this.dialog.querySelector<HTMLElement>('.mode-selector-scroll');
    if (next) {
      next.scrollLeft = scroll * viewport().scale;
      next.addEventListener('wheel', event => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && next.scrollWidth > next.clientWidth) {
          next.scrollLeft += event.deltaY; event.preventDefault();
        }
      }, { passive: false });
    }
    if (action) [...this.dialog.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action && node.dataset.value === value && node.dataset.nativePath === path)?.focus({ preventScroll: true });
  }

  private mapPreview(arena: Arena) {
    const width = arena.rows[0].length;
    const height = arena.rows.length;
    const rectangles: string[] = [];
    arena.rows.forEach((row, y) => [...row].forEach((code, x) => {
      const definition = this.data.tiles.find(t => t.TileCode === code);
      if (definition?.BlocksMovement === 'true' || definition?.IsForest === 'true') rectangles.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${definition.IsForest === 'true' ? '#e2b846' : code === 'W' ? '#66d1e9' : '#8a4b6f'}"/>`);
    }));
    return `<svg viewBox="0 0 ${width} ${height}" aria-label="${escape(arena.displayName)} map" role="img"><rect width="${width}" height="${height}" fill="#b98163"/>${rectangles.join('')}</svg>`;
  }

  settings() {
    if (this.assets) { this.nativePage(settingsScreen(this.assets, this.store), 'settings'); return; }
    const p = this.store.value;
    this.modal('SETTINGS', `<div class="setting-row"><label for="sound">SOUND EFFECTS</label><input id="sound" type="checkbox" data-setting="sound" ${p.sound ? 'checked' : ''}></div><div class="setting-row"><label for="music">MUSIC</label><input id="music" type="checkbox" data-setting="music" ${p.music ? 'checked' : ''}></div><div class="setting-row"><label for="sound-volume">SOUND VOLUME</label><input id="sound-volume" type="range" min="0" max="100" step="1" value="${settingsAudioLevel(p, 'sound')}" data-setting="soundVolume"></div><div class="setting-row"><label for="music-volume">MUSIC VOLUME</label><input id="music-volume" type="range" min="0" max="100" step="1" value="${settingsAudioLevel(p, 'music')}" data-setting="musicVolume"></div><div class="setting-row"><label for="difficulty">BOT DIFFICULTY</label><select id="difficulty" data-setting="difficulty">${['Easy', 'Normal', 'Hard'].map(d => `<option ${p.difficulty === d ? 'selected' : ''}>${d}</option>`).join('')}</select></div><p class="dialog-note">Difficulty changes apply to the next match. Progress is stored on this browser.</p><button class="blue-button full" data-action="fullscreen">${icon('fullscreen')} FULLSCREEN</button>`);
  }

  refreshSettingsAudio() {
    if (!this.assets || !this.dialog?.classList.contains('native-settings')) return;
    const art = this.dialog.querySelector<HTMLElement>('[data-settings-art]');
    if (art) {
      const focused = document.activeElement as HTMLElement;
      const path = art.contains(focused) ? focused.dataset.nativePath : undefined;
      const { width, height } = viewport();
      art.innerHTML = settingsPanelArt(this.assets, this.store.value, width, height);
      if (path) [...art.querySelectorAll<HTMLElement>('[data-native-path]')].find(node => node.dataset.nativePath === path)?.focus({ preventScroll: true });
    }
    for (const channel of ['sound', 'music'] as const) {
      const input = this.dialog.querySelector<HTMLInputElement>(`[data-setting="${channel}Volume"]`);
      if (input) input.value = String(this.store.value[channel] ? Math.round((this.store.value[`${channel}Volume`] ?? this.store.value.volume) * 100) : 0);
    }
  }

  profile() {
    if (!this.assets?.profile) throw new Error('Native profile is not ready');
    const current = this.dialog?.classList.contains('native-profile') ? this.dialog : null;
    const focused = document.activeElement as HTMLElement | null;
    const focusPath = current?.contains(focused) ? focused?.dataset.nativePath : undefined;
    const previousScale = current ? Number.parseFloat(current.style.getPropertyValue('--ui-scale')) : 1;
    const logicalScroll = current && previousScale > 0
      ? (current.querySelector<HTMLElement>('.native-profile-scroll')?.scrollTop ?? 0) / previousScale : 0;
    const canvas = this.profileCanvas ?? document.querySelector<HTMLCanvasElement>('#game');
    const markup = nativeProfile(this.assets, this.store, this.data, this.profileExpanded);
    if (current) {
      if (canvas) document.body.append(canvas);
      current.innerHTML = markup;
      current.style.setProperty('--ui-scale', String(viewport().scale));
    } else this.nativePage(markup, 'profile');
    mountProfileScroll(this.dialog!, this.assets.profile);
    if (canvas) { mountProfileActor(this.dialog!, canvas, this.assets.profile); this.profileCanvas = canvas; }
    this.onResultsLayout([profileActorSlot(this.dialog!, this.assets, this.store.value.favorite)]);
    if (current) {
      const pane = current.querySelector<HTMLElement>('.native-profile-scroll');
      if (pane) pane.scrollTop = logicalScroll * viewport().scale;
      if (focusPath) [...current.querySelectorAll<HTMLElement>('[data-native-path]')]
        .find(node => node.dataset.nativePath === focusPath)?.focus({ preventScroll: true });
    }
  }

  profileFavorites() {
    if (!this.assets) return;
    this.collectionLogicalScroll = 0;
    const definitions = new NativeDefinitionPool();
    const content = collectionScreen(this.assets, this.data, this.store, this.portraits, '', this.store.value.favorite, this.collectionSort === 2, true, this.collectionSort, definitions, false).replaceAll('data-action="inspect-brawler"', 'data-action="profile-favorite-select"');
    this.nativePage(content, 'profile-favorites');
    this.bindCollectionScroll(definitions, this.store.value.favorite);
    for (const path of ['button_back']) this.dialog!.querySelector(`[data-native-path="screen_header/${path}"]`)?.setAttribute('data-action', 'profile');
  }

  private profileName(step: 1 | 2 | 3 = 1, candidate = '', error = '') {
    if (!this.assets) return;
    this.nameStep = step; this.nameCandidate = candidate;
    this.nativePage(nativeProfileName(this.assets, step, candidate, error), 'profile-name');
    this.dialog!.querySelector<HTMLInputElement>('#player-name')?.focus();
  }

  private advanceName() {
    const input = this.dialog?.querySelector<HTMLInputElement>('#player-name');
    const value = input?.value.trim().replace(/\s+/g, ' ') ?? '';
    input?.setCustomValidity('');
    if (this.nameStep === 3) {
      if (value !== this.assets!.texts.TID_CONFIRM_WORD) { input?.setCustomValidity(`Type ${this.assets!.texts.TID_CONFIRM_WORD}`); input?.reportValidity(); return; }
      this.onAction('rename', this.nameCandidate); return;
    }
    if (!value) { input?.setCustomValidity('Enter a name'); input?.reportValidity(); return; }
    if (this.nameStep === 1) this.profileName(2, value);
    else if (value === this.nameCandidate) this.profileName(3, value);
    else this.profileName(2, this.nameCandidate, this.assets!.texts.TID_ERROR_NAMES_DONT_MATCH);
  }

  eventInfo(arena: Arena) {
    if (!this.assets) return;
    this.nativePage(nativeEventInfo(this.assets, this.data, arena), 'event-info');
    this.dialog!.dataset.arena = arena.Name;
  }

  history() {
    if (this.assets?.battlelog) {
      this.nativePage(nativeBattlelog(this.assets, this.store.value.history, this.data), 'history');
      this.historyTimer = window.setInterval(() => { if (this.dialog && this.assets) updateBattlelogAges(this.dialog, this.assets.texts); }, HISTORY_LAYOUT.refreshMilliseconds);
      return;
    }
    const rows = this.store.value.history.map(r => `<div class="history-row"><img src="${this.portraits.get(r.brawler) ?? ''}" alt=""><span><b class="${r.victory ? 'text-green' : 'text-red'}">${r.victory ? 'VICTORY' : r.team === -1 ? 'DRAW' : 'DEFEAT'}${r.mode === 'Showdown' ? ` · #${r.rank}` : ''}</b><small>${MODE_INFO[r.mode]?.name ?? ''} · ${Math.floor(r.duration / 60)}:${String(Math.floor(r.duration % 60)).padStart(2, '0')} · ${r.kills} eliminations</small></span><strong>${r.trophyChange >= 0 ? '+' : ''}${r.trophyChange} ${icon('trophy')}</strong></div>`).join('');
    this.modal('BATTLE LOG', rows || `<div class="empty-state">${icon('history')}<h2>YOUR FIRST BRAWL AWAITS</h2><p>Play a match to start your battle log.</p></div>`);
  }

  trophies() {
    if (!this.assets?.trophyWorld) throw new Error('Trophy World interface has not loaded');
    this.nativePage('', 'trophies'); this.trophyView = new TrophyRoadView(this.dialog!, this.assets, this.store);
    this.dialog!.tabIndex = -1; this.dialog!.focus({ preventScroll: true });
    this.showNextReward();
  }

  private showNextReward() {
    if (!this.assets?.trophyWorld || !this.assets.rewards || !this.dialog || this.infoParent) return;
    const next = nextPendingPresentation(validateLedger(this.store.value.progression, this.assets.trophyWorld.data.milestones));
    if (!next) return;
    if (next.kind === 'native' && next.receipt.stage === 'opening') {
      const resolved = resolveNativeDelivery(next.receipt.source), parent = this.trophyView;
      this.starrDrop({ finalContainer: resolved.container, tapCount: resolved.opening.tapCount }, () => {
        this.rewardContinuing = true;
        void this.store.acknowledgeNativeOpening(this.assets!.trophyWorld!.data.milestones, next.receipt.key).then(() => {
          this.rewardContinuing = false;
          if (parent === this.trophyView && parent) this.showNextReward();
        }).catch(error => {
          this.rewardContinuing = false;
          if (parent === this.trophyView && parent) this.trophyMessage('COULD NOT SAVE', error instanceof Error ? error.message : String(error));
        });
      });
      return;
    }
    const receipt = next.kind === 'trophy' ? next.receipt : { index: next.receipt.rewardIndex, ...next.receipt.rewards[next.receipt.rewardIndex] };
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-reward';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.setAttribute('aria-label', 'Reward');
    dialog.dataset.rewardIndex = String(receipt.index);
    if (next.kind === 'native') dialog.dataset.nativeDelivery = next.receipt.key;
    dialog.innerHTML = `<div data-reward-background>${nativeRewardBackdrop(this.assets)}</div><div class="native-reward-stage" data-reward-stage></div><div class="native-reward-input" data-action="reward-continue" role="button" tabindex="0" aria-label="Continue"></div><p class="native-reward-error" role="alert" data-reward-error></p>`;
    const view = new RewardView(dialog.querySelector<HTMLElement>('[data-reward-stage]')!, this.assets, receipt, name => this.onRewardSound(name));
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.nativeRewardContext = next.kind === 'native' ? { key: next.receipt.key, index: next.receipt.rewardIndex } : null;
    this.rewardView = view; this.root.append(dialog); dialog.showModal(); dialog.querySelector<HTMLElement>('[data-action]')!.focus();
  }
  private async continueReward() {
    if (!this.rewardView || this.rewardContinuing || !this.assets?.trophyWorld) return;
    const view = this.rewardView; this.rewardContinuing = true;
    try {
      if (this.nativeRewardContext) await this.store.acknowledgeNativeReward(this.assets.trophyWorld.data.milestones, this.nativeRewardContext.key, this.nativeRewardContext.index);
      else await this.store.acknowledgeTrophyReward(this.assets.trophyWorld.data.milestones, view.receipt.index);
      this.rewardContinuing = false;
      if (this.rewardView !== view) return;
      this.back(); this.trophyView?.render(); this.showNextReward();
    } catch (error) {
      const field = this.dialog?.querySelector('[data-reward-error]');
      if (field) field.textContent = error instanceof Error ? error.message : String(error);
    } finally { this.rewardContinuing = false; }
  }

  private trophyMessage(title: string, message: string) {
    if (!this.assets || !this.dialog || this.infoParent) return;
    this.shopNotice = { title, message };
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-trophy-notice';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.innerHTML = nativeShopNotice(this.assets, title, message);
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal();
  }

  records() {
    if (!this.assets?.records || !this.dialog || !this.recordsOwner) throw new Error('Records parent is unavailable');
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-records';
    dialog.setAttribute('aria-label', this.assets.records.data.texts.EN.TID_RECORDS_TITLE ?? 'RECORDS');
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal();
    try {
      this.recordsView = new RecordsView(dialog, this.assets.records, this.store.value, this.data.roster, name => this.onAction('navigation-sound', name));
      dialog.querySelector<SVGElement>('[data-action="close"]')?.focus({ preventScroll: true });
    } catch (error) { this.back(); throw error; }
  }
  recordsFailure(message: string) {
    if (!this.recordsOwner || !this.dialog) return;
    const dialog = document.createElement('dialog'); dialog.className = 'native-page native-notice';
    dialog.style.setProperty('--ui-scale', String(viewport().scale)); dialog.innerHTML = this.noticeContent('COULD NOT LOAD', message);
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.back(); });
    this.infoFocus = document.activeElement as HTMLElement; this.infoParent = this.dialog; this.dialog = dialog;
    this.root.append(dialog); dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-action="close"]')?.focus({ preventScroll: true });
  }

  private async collectTrophyReward(index: number) {
    if (this.trophyClaiming || !this.assets?.trophyWorld || !this.trophyView || this.infoParent) return;
    this.trophyClaiming = true;
    const view = this.trophyView;
    try {
      if (nextPendingPresentation(validateLedger(this.store.value.progression, this.assets.trophyWorld.data.milestones))) { this.showNextReward(); return; }
      await this.store.claimTrophyReward(this.assets.trophyWorld.data.milestones, index);
      if (this.trophyView === view) { this.onAction('wallet-update', ''); this.showNextReward(); }
    } catch (error) {
      if (this.trophyView === view) this.trophyMessage(this.assets.texts.TID_RANK_POPUP_TITLE ?? 'TROPHY ROAD', error instanceof Error ? error.message : String(error));
    } finally { this.trophyClaiming = false; }
  }

  match(match: Match, footer?: TrainingFooterLibrary) {
    this.clearCombatIntro();
    this.combatControls?.dispose(); this.combatControls = null;
    this.combatHud?.dispose(); this.combatHud = null;
    this.clearTrainingHud();
    this.resultContext = null;
    document.querySelector('#native-result-background')?.remove();
    this.close();
    this.lastEvent = 0;
    if (!this.assets?.combatHud) throw new Error('Native combat HUD is unavailable');
    const pauseButton = match.mode === 'Training' ? '' : `<button class="pause-button square-button" data-action="pause" aria-label="Pause match">${icon('pause')}</button>`;
    this.root.innerHTML = `<section class="match-screen has-native-hud"><div class="native-match-hud"></div>${pauseButton}<div class="touch-stick move-stick" data-stick="move"><i></i></div><div class="touch-stick aim-stick" data-stick="aim"><i></i></div><button class="super-button" data-action="super" aria-label="Arm Super" disabled><span class="super-fill"></span>${icon('skull')}</button><div id="floating-layer"></div></section>`;
    if (match.mode === 'Training') {
      if (!footer) throw new Error('Native Training controls are unavailable');
      this.trainingHud = new TrainingHudView(this.root.querySelector('.native-match-hud')!, this.assets.combatHud, this.assets.texts);
      this.trainingHud.update(match, false);
      const host = document.createElement('div');
      host.className = 'native-training-controls';
      this.root.querySelector('.match-screen')!.append(host);
      this.trainingControls = new NativeTrainingControlsView(host, footer, {
        onExit: () => this.onAction('exit', ''),
      });
      this.trainingControls.update(this.assets.texts);
    } else {
      this.combatHud = new CombatHudView(this.root.querySelector('.native-match-hud')!, this.assets.combatHud, this.assets.texts);
      this.combatHud.update(match, false);
    }
    document.body.dataset.screen = 'match';
    if (this.assets?.combatControls) this.combatControls = new CombatControlsView(this.root, this.assets.combatControls);
  }

  updateMatch(match: Match, superAim: boolean, project: (p: Vec3) => { x: number; y: number }, paused = false) {
    const player = match.player;
    this.combatHud?.update(match, paused);
    this.trainingHud?.update(match, paused);
    if (this.assets) this.trainingControls?.update(this.assets.texts);
    const superButton = this.root.querySelector<HTMLButtonElement>('.super-button')!;
    superButton.disabled = player.superCharge < 1 || player.hp <= 0;
    superButton.classList.toggle('ready', player.superCharge >= 1);
    superButton.classList.toggle('armed', superAim);
    superButton.style.setProperty('--charge', `${player.superCharge * 100}%`);
    this.combatControls?.update(player.brawler.id, player.superCharge, superAim, player.hp > 0, paused);
    const floatingLayer = this.root.querySelector('#floating-layer')!;
    for (const event of match.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (event.type !== 'damage' && event.type !== 'heal') continue;
      const position = project({ x: event.x, y: 1.8, z: event.y });
      const text = document.createElement('span');
      text.className = `floating-number ${event.type === 'heal' ? 'healing-number' : ''}`;
      text.textContent = `${event.type === 'heal' ? '+' : ''}${Math.round(event.value)}`;
      text.style.left = `${position.x}px`;
      text.style.top = `${position.y}px`;
      floatingLayer.append(text);
      this.floating.push({ element: text, expires: match.time + 0.8 });
    }
    this.floating = this.floating.filter(f => { if (f.expires <= match.time) { f.element.remove(); return false; } return true; });
  }

  pause() { this.modal('PAUSED', `<button class="yellow-button full" data-action="resume">RESUME</button><button class="blue-button full" data-action="settings">${icon('settings')} SETTINGS</button><button class="red-button full" data-action="exit">EXIT TO LOBBY</button>`); }

  results(result: MatchResult, brawler: BrawlerData, fighters: Fighter[], stage: ResultStage = 'team', stats = false) {
    this.combatControls?.dispose(); this.combatControls = null;
    this.combatHud?.dispose(); this.combatHud = null;
    this.clearTrainingHud();
    this.close();
    if (!this.assets) throw new Error('Native result assets are unavailable');
    this.resultContext = { result, brawler, fighters, stage, stats };
    const layout = nativeResults(this.assets, this.store, result, fighters, stage, stats);
    let background = document.querySelector<HTMLElement>('#native-result-background');
    if (!background) { background = document.createElement('div'); background.id = 'native-result-background'; document.body.append(background); }
    background.innerHTML = layout.background;
    this.root.innerHTML = `<section class="native-results" data-stage="${stage}">${layout.content}</section>`;
    document.body.dataset.screen = 'result';
    this.onResultsLayout(resultActorSlots(this.root, layout));
  }

  failure(message: string) {
    this.loadingArtwork?.dispose(); this.loadingArtwork = null;
    this.combatControls?.dispose(); this.combatControls = null;
    this.combatHud?.dispose(); this.combatHud = null;
    this.clearTrainingHud();
    this.root.innerHTML = `<section class="error-screen">${icon('skull')}<h1>COULDN’T START THE GAME</h1><p>${escape(message)}</p><button class="yellow-button" data-action="reload">TRY AGAIN</button></section>`;
  }
}

type Vec3 = { x: number; y: number; z: number };
