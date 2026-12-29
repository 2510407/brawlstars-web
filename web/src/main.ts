import { SKIN_SELECTOR_THUMBNAILS } from './render/actors/skin-selector-thumbnail-packages';
import { SKIN_SELECTOR_PORTRAIT_INDEX } from './render/actors/skin-selector-portrait-packages';
import { dailyQuestsUnlocked, modeUnlocked } from './platform/progression/progression';
import './style.css';
import { Vector3 } from 'three';
import { RULES } from './game/core/config';
import { resolveAimPoint } from './game/core/player-facing';
import { Match, createTrainingGroundMatch } from './game/core/match';
import { requiredCombatSummons } from './render/combat/combat-preload';
import type { Arena, GameData, Mode } from './game/core/types';
import { AudioSystem } from './platform/audio/audio';
import { InputController } from './platform/input/input';
import { ProfileStore } from './platform/profile/profile';
import { ModelLibrary } from './render/actors/models';
import { GameRenderer } from './render/core/renderer';
import { AppUI } from './ui/shell/app';
import { NativeAssets,viewport } from './ui/shell/native-assets';
import { LOCAL_LOBBY_THEME, lobbyThemeMusic } from './ui/lobby/lobby-background';
import { LobbyBackgroundCanvas } from './ui/lobby/lobby-background-canvas';
import { loadHeroBackground } from './ui/collection/hero-background';
import { HeroPanelOverlay } from './ui/collection/hero-panel-overlay';
import { prepareThemedLoadingArtwork } from './ui/loading/themed-loading';
import { ThemedLoadingCanvas } from './ui/loading/themed-loading-canvas';
import { prepareHomeTrophyRewards } from './ui/lobby/home-trophy-reward-binding';
import { INBOX_BUILD } from './ui/social/inbox-build';
import { RANKED_TRACK_BUILD } from './ui/lobby/ranked-track-build';
import { CURRENT_COLLECTION_BUILD } from './ui/collection/current-collection-build';
import { SETTINGS_SLIDER_AUDIO_BUILD } from './platform/audio/settings-slider-audio-build';
import { settingsAudioLevel, type AudioChannel } from './ui/settings/settings-layout';
import { NativeMotionPlayer } from './ui/core/native-motion';
import { PASS_INFORMATION_PLAYBACK } from './ui/progression/native-pass-information';
import { RECORDS_BUILD } from './ui/progression/native-records';
import { createFriendlyRoom, friendlyPlan, setFriendlyBrawler, setFriendlyMap, type FriendlyRoom } from './platform/social/friendly-room';
import { MapArchive, MapMakerSession } from './platform/mapmaker/mapmaker';
import { ensureCombatData, loadGameData } from './platform/data/game-data';
import { withCannonSource } from './game/combat/cannon-source';
import { preloadLobby } from './ui/shell/lobby-preload';
import { ResourceCache } from './platform/data/resource-cache';
import { FramePerformance } from './platform/performance/frame-performance';
import type { PennyCannonLibrary } from './render/combat/penny-cannon';
import { PennyCombatSources } from './render/combat/penny-combat-sources';

const CONFIG = { maxFrame: 0.1, maxSteps: 6, defaultMode: 'GemGrab' as Mode };
const root = document.querySelector<HTMLElement>('#app')!;
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const labels = document.querySelector<HTMLElement>('#labels')!;
const framePerformance = new FramePerformance();
const qualityParams = new URLSearchParams(window.location.search);
const autoResolution = qualityParams.get('quality') !== 'fixed';
let performanceContext = '';
const hudProjection = new Vector3();
const performanceOverlay = qualityParams.get('perf') === '1' ? document.createElement('output') : null;
if (performanceOverlay) {
  performanceOverlay.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483647;pointer-events:none;padding:8px 10px;background:rgba(12,16,20,.88);color:#e9f5ee;font:12px/1.5 monospace;white-space:pre;max-width:calc(100vw - 16px);border-radius:5px;font-variant-numeric:tabular-nums;';
  performanceOverlay.textContent = 'Measuring frame timing…';
  document.body.append(performanceOverlay);
}
const store = new ProfileStore();
const library = new ModelLibrary();
const audio = new AudioSystem();
let renderer: GameRenderer | null = null;
const skinRequests = new ResourceCache<import('./render/actors/skin-actors').SkinActorLibrary>(12,
  skin => { renderer?.forgetSkinActor(skin); skin.dispose(); },
  skin => !!renderer?.usesSkinActor(skin) || !!renderer?.hasSkinActor(skin)
    && (skin.brawlerId === store.value.selected || skin.brawlerId === store.value.favorite));
async function prepareEquippedSkin(brawlerId: string, accept: () => boolean = () => true, randomize = false) {
  let profile = store.value;
  if (randomize && profile.skinPreferences?.randomSkinByBrawler?.[brawlerId]) {
    const [{ loadSkinCatalogue }, { drawRandomSkin, selectorPreferences }] = await Promise.all([import('./platform/profile/equipped-skin'), import('./platform/profile/skin-selector-account')]);
    const catalogue = await loadSkinCatalogue();
    profile = { ...profile, skinPreferences: selectorPreferences(catalogue, profile, brawlerId, drawRandomSkin(catalogue, profile, brawlerId, Math.random())) };
  }
  if (!profile.skinPreferences?.selectedSkinByBrawler[brawlerId]) { if (accept()) renderer?.setSkinActor(brawlerId, null); return null; }
  const { equippedSkin } = await import('./platform/profile/equipped-skin');
  const id = await equippedSkin(profile, brawlerId);
  if (!id) { if (accept()) renderer?.setSkinActor(brawlerId, null); return null; }
  const skin = await skinRequests.load(id, () => import('./render/actors/skin-actors').then(module => module.SkinActorLibrary.load(id)));
  if (accept()) renderer!.setSkinActor(brawlerId, skin);
  return skin;
}
let cannonRequest: Promise<{ actors: PennyCannonLibrary; sources: PennyCombatSources }> | null = null;
async function prepareCannon() {
  if (!cannonRequest) cannonRequest = (async () => {
    const actorModule = await import('./render/combat/penny-cannon');
    const prepared = await Promise.allSettled([actorModule.PennyCannonLibrary.load(), PennyCombatSources.load()]);
    const actors = prepared[0].status === 'fulfilled' ? prepared[0].value : null;
    const sources = prepared[1].status === 'fulfilled' ? prepared[1].value : null;
    try {
      const failure = prepared.find(result => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
      await actors!.ensure();
      return { actors: actors!, sources: sources! };
    } catch (error) { actors?.dispose(); sources?.dispose(); throw error; }
  })().catch(error => { cannonRequest = null; throw error; });
  return cannonRequest;
}
type TrainingGroundAssets = Awaited<ReturnType<typeof import('./platform/data/training-ground-assets').prepareTrainingGroundAssets>>;
let trainingRequest: Promise<TrainingGroundAssets> | null = null;
function prepareTraining() {
  if (!trainingRequest) trainingRequest = import('./platform/data/training-ground-assets')
    .then(module => module.prepareTrainingGroundAssets(data, library))
    .catch(error => { trainingRequest = null; throw error; });
  return trainingRequest;
}
let tryReturnBrawler: string | null = null;
let match: Match | null = null;
let paused = false;
let screen: 'loading' | 'lobby' | 'match' | 'result' = 'loading';
let lastFrame = 0;
let pausedDraw: { match: Match; revision: number } | null = null;
let accumulator = 0;
let lastShot = 0;
let ui: AppUI;
let input: InputController;
let data: GameData;
let animation = 0;
let assetRequest = 0;
let assetLoading = false;
let graphicsFailed = false;
let stopLobbyPreload: (() => void) | null = null;
let friendlyRoom: FriendlyRoom | null = null;
let mapMakerSession: MapMakerSession | null = null;
let mapMakerTesting = false;
const nativeMotion = new NativeMotionPlayer(document.body);
let lobbyBackgroundCanvas: LobbyBackgroundCanvas | null = null;
let lobbyBackgroundFailed = false;
let heroBackground: { brawlerId: string; host: HTMLElement; canvas: LobbyBackgroundCanvas; panel: HeroPanelOverlay | null } | null = null;

function disposeHeroBackground() {
  heroBackground?.panel?.dispose();
  heroBackground?.canvas.dispose(); heroBackground?.host.remove(); heroBackground = null;
}
window.addEventListener('beforeunload', disposeHeroBackground);

async function fullscreen() {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
  catch (error) { console.warn('Fullscreen is unavailable.', error); }
}

function currentArena(): Arena {
  const arena = data.maps.find(m => m.Name === store.value.arena && m.GameModeVariation === store.value.mode) ?? data.maps.find(m => m.GameModeVariation === store.value.mode);
  if (!arena) throw new Error(`No map is available for ${store.value.mode}`);
  store.value.arena = arena.Name;
  return arena;
}

function applyAudio() {
  Object.assign(audio, { music: store.value.music, sound: store.value.sound,
    soundVolume: store.value.soundVolume ?? store.value.volume,
    musicVolume: store.value.musicVolume ?? store.value.volume });
  audio.apply();
}

function setSettingsAudioValue(channel: AudioChannel, value: number) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  if (settingsAudioLevel(store.value, channel) !== percent) audio.effect(SETTINGS_SLIDER_AUDIO_BUILD.name);
  store.value[`${channel}Volume`] = percent / 100;
  store.value[channel] = percent > 0;
}

function showLobby(persistProfile = true) {
  friendlyRoom = null;
  mapMakerSession = null; mapMakerTesting = false;
  input.reset(); input.active = false;
  match = null; paused = false; screen = 'lobby';
  renderer!.leaveMatch();
  renderer!.select(data.roster.find(b => b.id === store.value.selected)!);
  ui.lobby(currentArena());
  refreshHomeTrophyRewards();
  audio.setState('menu');
  if (persistProfile) store.save();
}

function refreshHomeTrophyRewards() {
  if (!ui.assets || friendlyRoom) return;
  void prepareHomeTrophyRewards(ui.assets, store).then(() => ui.updateHomeTrophyRewards()).catch(error => console.error('Home trophy reward artwork could not be loaded', error));
}

function showFriendly() {
  if (!friendlyRoom) return;
  const plan = friendlyPlan(friendlyRoom, data);
  input.reset(); input.active = false;
  match = null; paused = false; screen = 'lobby';
  renderer!.leaveMatch(); renderer!.showResults([]);
  ui.lobby(plan.arena, friendlyRoom); audio.setState('menu');
}

async function prepareFriendly() {
  const room = createFriendlyRoom(data, store.value), request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    await Promise.all([ui.assets!.ensureFriendly(), library.ensure([room.brawlerId])]);
    if (request !== assetRequest) return;
    friendlyRoom = room; showFriendly();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareInbox() {
  const request = ++assetRequest, owner = ui.inboxOwner;
  const active = document.activeElement;
  const trigger = root.querySelector<HTMLElement>('.native-nav-menu [data-action="navigation-unavailable:inbox"]')
    ?? (active instanceof Element && typeof (active as HTMLElement).focus === 'function' ? active as HTMLElement : null);
  const cancel = () => {
    if (request !== assetRequest || !assetLoading) return false;
    ++assetRequest; assetLoading = false;
    if (ui.cancelInboxLoad === cancel) ui.cancelInboxLoad = null;
    ui.cancelLoading();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    return true;
  };
  assetLoading = true; ui.cancelInboxLoad = cancel; ui.busy('LOADING');
  root.querySelector<HTMLElement>('.asset-loading [data-action="cancel-load"]')?.focus();
  try {
    const native = await ui.assets!.ensureInbox(INBOX_BUILD.graph);
    if (request !== assetRequest || owner !== ui.inboxOwner) return;
    if (ui.cancelInboxLoad === cancel) ui.cancelInboxLoad = null;
    ui.busy();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    ui.inbox(native);
  } catch (error) {
    if (request === assetRequest && owner === ui.inboxOwner) {
      if (ui.cancelInboxLoad === cancel) ui.cancelInboxLoad = null;
      ui.busy(); ui.inboxLoadFailure(error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (request === assetRequest) {
      if (ui.cancelInboxLoad === cancel) ui.cancelInboxLoad = null;
      assetLoading = false; ui.busy();
    }
  }
}

async function prepareRanked() {
  const request = ++assetRequest, owner = ui.rankedOwner;
  const initialTrigger = document.activeElement as HTMLElement;
  const trigger = () => root.querySelector<HTMLElement>('.native-home [data-action="ranked"]') ?? (initialTrigger?.isConnected ? initialTrigger : undefined);
  const cancel = () => {
    if (request !== assetRequest || !assetLoading) return false;
    ++assetRequest; assetLoading = false; ui.cancelRankedLoad = null; ui.cancelLoading();
    trigger()?.focus({ preventScroll: true });
    return true;
  };
  assetLoading = true; ui.cancelRankedLoad = cancel; ui.busy('LOADING', true);
  root.querySelector<HTMLElement>('.asset-loading [data-action="cancel-load"]')?.focus();
  try {
    await ui.assets!.ensureRankedTrack(RANKED_TRACK_BUILD.graph);
    if (request !== assetRequest || owner !== ui.rankedOwner) return;
    ui.cancelRankedLoad = null; ui.busy();
    trigger()?.focus({ preventScroll: true });
    ui.ranked(trigger());
  } catch (error) {
    if (request === assetRequest && owner === ui.rankedOwner) { ui.cancelRankedLoad = null; ui.busy(); ui.rankedLoadFailure(error instanceof Error ? error.message : String(error), trigger()); }
  } finally {
    if (request === assetRequest) { ui.cancelRankedLoad = null; assetLoading = false; ui.busy(); }
  }
}

async function prepareBrawlerSelector(destination: 'collection' | 'profile-favorites' = 'collection') {
  const request = ++assetRequest, owner = ui.assetLoadOwner;
  const focus = document.activeElement as HTMLElement;
  const loadingViewport = { width: window.innerWidth, height: window.innerHeight };
  const cancel = () => {
    if (request !== assetRequest || !assetLoading) return false;
    ++assetRequest; assetLoading = false; ui.cancelBrawlerSelectorLoad = null; ui.cancelLoading();
    if (destination === 'profile-favorites' && (window.innerWidth !== loadingViewport.width || window.innerHeight !== loadingViewport.height)) ui.resize();
    const returnFocus = focus?.isConnected ? focus : destination === 'profile-favorites'
      ? root.querySelector<HTMLElement>('.native-profile [data-action="profile-favorite"]') : null;
    returnFocus?.focus({ preventScroll: true });
    return true;
  };
  ui.cancelBrawlerSelectorLoad = cancel;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets!.ensureBrawlerSelector(CURRENT_COLLECTION_BUILD);
    if (request === assetRequest && owner === ui.assetLoadOwner) {
      ui.cancelBrawlerSelectorLoad = null;
      if (destination === 'profile-favorites') ui.profileFavorites(); else ui.brawlers();
    }
  } catch (error) {
    if (request === assetRequest && owner === ui.assetLoadOwner) ui.brawlerSelectorLoadFailure(error instanceof Error ? error.message : String(error), destination === 'profile-favorites' ? 'profile-favorite' : 'brawlers');
  } finally { if (request === assetRequest) { ui.cancelBrawlerSelectorLoad = null; assetLoading = false; ui.busy(); } }
}

async function prepareModeSelector() {
  const request = ++assetRequest, owner = ui.modeSelectorOwner;
  const focus = document.activeElement as HTMLElement;
  const cancel = () => {
    if (request !== assetRequest || !assetLoading) return false;
    ++assetRequest; assetLoading = false; ui.cancelModeSelectorLoad = null; ui.cancelLoading();
    if (focus?.isConnected) focus.focus({ preventScroll: true });
    return true;
  };
  ui.cancelModeSelectorLoad = cancel;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets!.ensureModeSelector();
    if (request === assetRequest && owner === ui.modeSelectorOwner) { ui.cancelModeSelectorLoad = null; ui.modes(); }
  } catch (error) {
    if (request === assetRequest && owner === ui.modeSelectorOwner) ui.modeSelectorLoadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { ui.cancelModeSelectorLoad = null; assetLoading = false; ui.busy(); } }
}

async function prepareLeaderboards(ranked = false) {
  const request = ++assetRequest, owner = ui.leaderboardOwner;
  const cancel = () => {
    if (request !== assetRequest || !assetLoading) return false;
    ++assetRequest; assetLoading = false; ui.cancelLeaderboardLoad = null; ui.cancelLoading(); return true;
  };
  assetLoading = true; ui.cancelLeaderboardLoad = cancel; ui.busy('LOADING');
  try {
    await ui.assets!.ensureLeaderboards();
    if (request !== assetRequest || owner !== ui.leaderboardOwner) return;
    if (ui.cancelLeaderboardLoad === cancel) ui.cancelLeaderboardLoad = null;
    ui.leaderboards({}, ranked);
  } catch (error) {
    if (request === assetRequest && owner === ui.leaderboardOwner) ui.leaderboardLoadFailure(error instanceof Error ? error.message : String(error));
  } finally {
    if (request === assetRequest) {
      if (ui.cancelLeaderboardLoad === cancel) ui.cancelLeaderboardLoad = null;
      assetLoading = false; ui.busy();
    }
  }
}

function showMapMaker() {
  if (!mapMakerSession) return;
  input.reset(); input.active = false;
  match = null; paused = false; screen = 'lobby'; mapMakerTesting = false;
  renderer!.leaveMatch(); renderer!.showResults([]);
  ui.mapMaker(mapMakerSession, library); audio.setState('menu');
}

async function prepareMapMaker() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    const assets = await ui.assets!.ensureMapMaker(data);
    if (request !== assetRequest) return;
    await library.extendEnvironments(data.build, assets.game.environmentModels, assets.materials);
    const modelIds = new Set<string>(library.arenaModelIds());
    Object.values(assets.game.specialTileModels ?? {}).forEach(id => modelIds.add(id));
    for (const row of assets.catalogue.environments) {
      const theme = assets.game.themes.find(theme => theme.source.Name === row.theme);
      if (!theme) throw new Error(`Map Maker environment is unavailable: ${row.theme}`);
      Object.values(theme.models).forEach(id => modelIds.add(id));
    }
    await library.ensure([...modelIds]);
    if (request !== assetRequest) return;
    const archive = new MapArchive(assets.game, assets.catalogue);
    mapMakerSession = new MapMakerSession(assets.game, assets.catalogue, archive);
    friendlyRoom = null; showMapMaker();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

function returnFromMatch() {
  const inspected = tryReturnBrawler;
  tryReturnBrawler = null;
  if (mapMakerSession) showMapMaker();
  else if (friendlyRoom) showFriendly();
  else showLobby(!inspected);
  if (inspected) void prepareBrawler(inspected, false);
}

async function startMatch(brawlerId = store.value.selected, destination: 'battle' | 'practice' | 'training' = 'battle') {
  if (!data.roster.some(brawler => brawler.id === brawlerId)) return;
  if (destination === 'battle' && !friendlyRoom && !mapMakerTesting && !modeUnlocked(store.value.mode, store.value.progression)) { await prepareTrophyWorld(); return; }
  const request = ++assetRequest;
  tryReturnBrawler = destination === 'battle' ? null : brawlerId;
  input.reset(); ui.close();
  input.active = false; assetLoading = true; ui.busy('LOADING ARENA');
  try {
  const plan = destination !== 'training' && friendlyRoom ? friendlyPlan(friendlyRoom, data) : null;
  const mapPlan = destination !== 'training' && mapMakerTesting && mapMakerSession ? { data: mapMakerSession.game, arena: mapMakerSession.arena() } : null;
  let matchData = mapPlan?.data ?? data;
  await ensureCombatData(matchData);
  if (request !== assetRequest) return;
  const training = destination === 'training' ? await prepareTraining() : null;
  if (request !== assetRequest) return;
  if (training) matchData = training.game;
  const seed = Date.now(), arena = training?.layout.sourceArena ?? mapPlan?.arena ?? plan?.arena ?? currentArena(), selected = training ? brawlerId : plan?.brawler.id ?? brawlerId;
  const difficulty = plan?.difficulty ?? store.value.difficulty;
  const ranked = destination === 'battle' && !mapPlan && (plan?.ranked ?? true);
  const construct = (game: GameData) => training
    ? createTrainingGroundMatch(game, training.layout.sourceArena, selected, training.layout, seed, store.value.name)
    : new Match(game, arena, selected, difficulty, seed, store.value.name, ranked);
  await prepareEquippedSkin(selected, () => request === assetRequest, destination === 'battle');
  if (request !== assetRequest) return;
  let next = construct(matchData);
  if (next.fighters.some(fighter => fighter.brawler.id === 'penny')) {
    const cannon = await prepareCannon();
    if (request !== assetRequest) return;
    const base = matchData;
    matchData = withCannonSource(base, cannon.actors.source);
    next = construct(matchData);
    const labels = await ui.assets!.ensureFighterLabels();
    if (request !== assetRequest) return;
    await Promise.all([renderer!.effectGraphics.registerCannon(base, matchData, cannon.sources),
      renderer!.projectileGraphics.registerCannon(base, cannon.sources), renderer!.combatShadowGraphics.registerCannon(base, matchData, cannon.actors.source)]);
    if (request !== assetRequest) return;
    labels.registerCannon(cannon.actors.source.character); audio.registerCannonSounds(cannon.sources.data.sounds);
    renderer!.registerCannon(cannon.actors);
  }
  if (plan || mapPlan) for (const fighter of next.fighters) if (fighter.id !== 0) fighter.name = ui.assets!.texts[`TID_BOT_${fighter.id}`];
  const theme = matchData.themes.find(t => t.source.Name === next.arena.LocationTheme);
  if (!theme) throw new Error(`Source theme is missing: ${next.arena.LocationTheme}`);
  const arenaModels = training
    ? [...library.arenaModelIds(), ...requiredCombatSummons(next).map(kind => library.combatPetSource(kind).id)]
    : library.arenaModelIds(true);
  await Promise.all([training ? undefined : ui.assets?.ensureResults(), training ? undefined : ui.assets?.ensureCombatIntro(), ui.assets?.ensureCombatControls(), ui.assets?.ensureFighterLabels(), ui.assets?.ensureCombatHud(), renderer!.projectileGraphics.ensure(next, matchData), renderer!.effectGraphics.ensure(next, matchData), renderer!.pickupGraphics.ensure(next.mode, matchData, next.arena.LocationTheme), renderer!.fighterFloorGraphics.ensure(matchData), renderer!.combatShadowGraphics.ensure(matchData), library.ensure([...arenaModels, ...next.fighters.map(f => f.brawler.id), ...Object.values(theme.models)], (loaded, total) => { if (request === assetRequest && assetLoading) ui.busy(`LOADING ARENA ${Math.round(loaded / total * 100)}%`); })]);
  if (request !== assetRequest) return;
  audio.requireEffects(renderer!.effectGraphics.requiredSounds);
  await audio.ensureStudioEffects(renderer!.effectGraphics.requiredStudioSounds);
  if (request !== assetRequest) return;
  if (training) renderer!.registerTrainingTargets(training.actors);
  renderer!.enterMatch(next);
  match = next; paused = false; screen = 'match'; accumulator = 0; lastShot = 0;
  audio.setTheme(training?.musicTheme ?? next.arena.LocationTheme);
  if (training) {
    next.introPresented = true;
    ui.match(next, training.footer); input.reset(); input.active = true; audio.setState('battle');
  } else {
    audio.setState('intro');
    ui.beginCombatIntro(next);
    renderer!.introActors.prepare(ui.combatIntro!.surfaces);
    ui.combatIntro!.update(0);
  }
  lastFrame = performance.now();
  } catch (error) {
    if (request === assetRequest) { if(match || tryReturnBrawler || friendlyRoom || mapMakerSession) returnFromMatch();ui.loadFailure(error instanceof Error ? error.message : String(error)); }
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareBrawler(id: string, select: boolean) {
  const brawler = data.roster.find(b => b.id === id);
  if (!brawler) return;
  const request = ++assetRequest, owner = ui.assetLoadOwner;
  assetLoading = true; ui.busy(`LOADING ${brawler.name.toUpperCase()}`);
  try {
    const [, skin] = await Promise.all([library.ensure([id]), prepareEquippedSkin(id), select ? undefined : ui.assets?.ensureBrawlerDetails()]);
    if (request !== assetRequest || owner !== ui.assetLoadOwner) return;
    if (!select) {
      const prepared = await prepareHeroArtwork(id, skin?.id, () => request === assetRequest && owner === ui.assetLoadOwner);
      if (!prepared) return;
      disposeHeroBackground(); heroBackground = prepared;
    }
    if (select && friendlyRoom) { friendlyRoom = setFriendlyBrawler(friendlyRoom, data, id); showFriendly(); }
    else if (select) { store.value.selected = id; showLobby(); }
    else { ui.brawler(brawler); renderer!.select(brawler, 'hero'); }
  } catch (error) {
    if (request === assetRequest && owner === ui.assetLoadOwner) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareHeroArtwork(id: string, skinId: string | undefined, current: () => boolean) {
  const source = await loadHeroBackground(skinId);
  if (!current()) return null;
  const host = document.createElement('div'); host.hidden = true; host.id = 'native-hero-background';
  host.style.cssText = 'position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden';
  document.body.append(host);
  let artwork: LobbyBackgroundCanvas | undefined, panel: HeroPanelOverlay | null = null;
  try {
    artwork = await LobbyBackgroundCanvas.create(host, source.data, source.root,
      error => { host.hidden = true; ui.loadFailure(error.message); }, 'screen-center');
    if (!current()) { artwork.dispose(); host.remove(); return null; }
    panel = await HeroPanelOverlay.create(ui.assets!.heroRightUI.data);
    if (!current()) { artwork.dispose(); panel?.dispose(); host.remove(); return null; }
    return { brawlerId: id, host, canvas: artwork, panel };
  } catch (error) { artwork?.dispose(); panel?.dispose(); host.remove(); throw error; }
}

async function prepareSkinSelector() {
  const id = ui.heroBrawlerId; if (!id) return;
  const request = ++assetRequest, owner = ui.assetLoadOwner;
  assetLoading = true; ui.busy('LOADING SKINS');
  try {
    const [{ loadSkinCatalogue }, account, { loadSelectorAssets }, { SKIN_SELECTOR_BUILD }] = await Promise.all([
      import('./platform/profile/equipped-skin'), import('./platform/profile/skin-selector-account'),
      import('./ui/collection/skin-selector-assets'), import('./ui/collection/skin-selector-build')]);
    const [catalogue, scenes] = await Promise.all([loadSkinCatalogue(), loadSelectorAssets(SKIN_SELECTOR_BUILD)]);
    if (request !== assetRequest || owner !== ui.assetLoadOwner) return;
    const choices = account.selectorChoices(catalogue, store.value, id);
    const view = ui.skinSelector(scenes, choices, name => void equipBrawlerSkin(id, name), {
      enabled: () => account.randomSkinEnabled(store.value, id),
      included: name => account.randomSkinIncluded(store.value, id, name),
      toggleSkin: name => {
        try {
          const previous = store.value.skinPreferences;
          store.value.skinPreferences = account.randomSkinPoolPreferences(catalogue, store.value, id, name);
          if (!store.save()) { store.value.skinPreferences = previous; throw new Error('Could not save Random Skin pool'); }
          view.render();
          [...document.querySelectorAll<HTMLElement>('[data-selector-skin]')].find(node => node.dataset.selectorSkin === name)?.focus({ preventScroll: true });
        } catch (error) { ui.loadFailure(error instanceof Error ? error.message : String(error)); }
      },
      toggle: () => {
        const previous = store.value.skinPreferences;
        store.value.skinPreferences = account.randomSkinPreferences(store.value, id, !account.randomSkinEnabled(store.value, id));
        if (!store.save()) { store.value.skinPreferences = previous; ui.loadFailure('Could not save Random Skin'); return; }
        ui.resize();
        document.querySelector<HTMLElement>('.native-skin-selector [data-action="toggle-random-skin"]')?.focus();
      },
    });
    void prepareSelectorPortraits(view, id, choices);
  } catch (error) {
    if (request === assetRequest && owner === ui.assetLoadOwner) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareSelectorPortraits(view: import('./ui/collection/native-skin-selector').NativeSkinSelectorView,
  brawlerId: string, choices: import('./platform/profile/skin-selector-account').SelectorChoice[]) {
  const [{ SkinSelectorPortraitRenderer, loadSelectorPortraitIndex, loadSelectorPortraitCamera },
    { SkinActorLibrary, SKIN_ACTOR_PACKAGES }] = await Promise.all([
      import('./render/actors/skin-selector-portraits'), import('./render/actors/skin-actors')]);
  if (!view.active) return;
    const remaining = new Set(choices.map(choice => choice.name));
    const { loadSelectorThumbnail } = await import('./render/actors/skin-selector-thumbnails');
    if (SKIN_SELECTOR_THUMBNAILS) await Promise.all(choices.map(async choice => {
      try {
        const thumbnail = await loadSelectorThumbnail(SKIN_SELECTOR_THUMBNAILS, choice.name,
          SKIN_SELECTOR_PORTRAIT_INDEX.sha256, view.actorBounds, view.actorReferenceBounds);
        if (thumbnail && view.active) {
          await view.setPortrait(choice.name, thumbnail.blob, thumbnail.titleTid ? ui.assets!.texts[thumbnail.titleTid] : undefined);
          remaining.delete(choice.name);
        }
      } catch (error) { console.warn('Could not load a published skin portrait.', choice.name, error); }
    }));
    if (!view.active || !remaining.size) return;
    const renderer = new SkinSelectorPortraitRenderer();
  try {
    const index = await loadSelectorPortraitIndex(SKIN_SELECTOR_PORTRAIT_INDEX), base = index.baseRoster[brawlerId];
    const [left, top, right, bottom] = view.actorBounds, sampling = viewport().scale * Math.min(devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round((right - left) * sampling)), height = Math.max(1, Math.round((bottom - top) * sampling));
    const [refLeft, refTop, refRight, refBottom] = view.actorReferenceBounds;
    const referenceViewport = { width: (refRight - refLeft) * sampling, height: (refBottom - refTop) * sampling,
      offsetX: (left - refLeft) * sampling, offsetY: (top - refTop) * sampling };
    for (const choice of [...choices].sort((a, b) => Number(b.active) - Number(a.active))) {
      if (!view.active) break;
        if (!remaining.has(choice.name)) continue;
      let skin: import('./render/actors/skin-actors').SkinActorLibrary | null = null;
      let portraitActor: import('./render/actors/models').ActorModel | null = null;
      try {
        view.portraitPhase(choice.name, 'loading-model');
        let portrait;
        if (choice.isBaseSkin) {
          if (!base?.profileAnim || !base.portraitCameraFile) throw new Error('Base skin portrait source is missing');
          const animation = library.sourceAction(brawlerId, base.profileAnim, 'ProfileAnim');
          portrait = { actor: library.sourceActor(brawlerId, 'menu'), profileAction: animation.action, cameraFile: base.portraitCameraFile };
        } else {
          if (!Object.hasOwn(SKIN_ACTOR_PACKAGES, choice.name)) {
            view.portraitPhase(choice.name, 'missing-package');
            continue;
          }
          skin = await SkinActorLibrary.loadPortrait(choice.name as import('./render/actors/skin-actors').SupportedSkinActor);
          portrait = skin.selectorPortrait();
        }
        portraitActor = portrait.actor;
        view.portraitPhase(choice.name, 'loading-camera');
        const camera = await loadSelectorPortraitCamera(portrait.cameraFile, SKIN_SELECTOR_PORTRAIT_INDEX);
        if (!view.active) break;
        view.portraitPhase(choice.name, 'rendering');
        const blob = await renderer.renderPortrait({ ...portrait, camera, width, height, referenceViewport,
          renderFaces: gl => skin ? skin.renderFaces(gl) : library.renderFaces(gl) });
        view.portraitPhase(choice.name, 'decoding-image');
        await view.setPortrait(choice.name, blob, skin?.heroTitleTid ? ui.assets!.texts[skin.heroTitleTid] : undefined);
      } catch (error) {
        view.portraitPhase(choice.name, 'failed');
        console.warn('Could not load a skin portrait.', choice.name, error);
      }
      finally { portraitActor?.stop(); skin?.dispose(); }
    }
  } catch (error) { console.warn('Could not load skin portraits.', error); }
  finally { renderer.dispose(); }
}

async function equipBrawlerSkin(id: string, name: string) {
  const request = ++assetRequest, owner = ui.assetLoadOwner;
  assetLoading = true; ui.busy('LOADING SKIN');
  let prepared: Awaited<ReturnType<typeof prepareHeroArtwork>> = null;
  try {
    const [{ loadSkinCatalogue, equippedSkin }, { selectorPreferences }, { SkinActorLibrary }] = await Promise.all([
      import('./platform/profile/equipped-skin'), import('./platform/profile/skin-selector-account'), import('./render/actors/skin-actors')]);
    const catalogue = await loadSkinCatalogue(), preferences = selectorPreferences(catalogue, store.value, id, name);
    const selected = await equippedSkin({ ...store.value, skinPreferences: preferences }, id);
    let skin: import('./render/actors/skin-actors').SkinActorLibrary | null = null;
    if (selected) {
      skin = await skinRequests.load(selected, () => SkinActorLibrary.load(selected));
    }
    if (request !== assetRequest || owner !== ui.assetLoadOwner) return;
    prepared = await prepareHeroArtwork(id, skin?.id, () => request === assetRequest && owner === ui.assetLoadOwner);
    if (!prepared) return;
    const previous = store.value.skinPreferences; store.value.skinPreferences = preferences;
    if (!store.save()) { store.value.skinPreferences = previous; throw new Error('Could not save the selected skin'); }
    renderer!.setSkinActor(id, skin);
    disposeHeroBackground(); heroBackground = prepared; prepared = null;
    ui.back();
    const brawler = data.roster.find(row => row.id === id)!;
    ui.brawler(brawler); renderer!.select(brawler, 'hero');
  } catch (error) {
    if (request === assetRequest && owner === ui.assetLoadOwner) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally {
    prepared?.canvas.dispose(); prepared?.panel?.dispose(); prepared?.host.remove();
    if (request === assetRequest) { assetLoading = false; ui.busy(); }
  }
}

async function prepareSettings() {
  const request = ++assetRequest, owner = ui.assetLoadOwner;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets?.ensureSettings();
    if (request === assetRequest && owner === ui.assetLoadOwner) ui.settings();
  } catch (error) {
    if (request === assetRequest && owner === ui.assetLoadOwner) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareBattlelog() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING BATTLE LOG');
  try {
    await ui.assets?.ensureBattlelog();
    if (request === assetRequest) ui.history();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareLobbyFeed(route: 'news' | 'esports') {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets!.ensureLobbyFeeds();
    if (request === assetRequest) ui.lobbyFeed(route);
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function preparePassScreen() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets!.ensurePassScreen();
    if (request === assetRequest) ui.passScreen();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function preparePassInformation() {
  const owner = ui.passInformationOwner;
  if (!owner) return;
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets!.ensurePassInformation();
    audio.requireEffects([PASS_INFORMATION_PLAYBACK.sound]);
    if (request === assetRequest && ui.passInformationOwner === owner) ui.passInformation();
  } catch (error) {
    if (request === assetRequest && ui.passInformationOwner === owner) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareRecords() {
  const owner = ui.recordsOwner;
  if (!owner) return;
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    await ui.assets!.ensureRecords();
    audio.requireEffects([RECORDS_BUILD.information.soundEvent]);
    if (request === assetRequest && ui.recordsOwner === owner) ui.records();
  } catch (error) {
    if (request === assetRequest && ui.recordsOwner === owner) ui.recordsFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareProfile(favorite = store.value.favorite) {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING PROFILE');
  try {
    if (!data.roster.some(b => b.id === favorite)) favorite = store.value.selected;
    await Promise.all([ui.assets?.ensureProfile(), library.ensure([favorite])]);
    if (request !== assetRequest) return;
    await prepareEquippedSkin(favorite, () => request === assetRequest);
    if (request === assetRequest) { store.value.favorite = favorite; store.save(); ui.profile(); }
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareNavigation(section: 'friends' | 'team') {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING');
  try {
    await Promise.all([ui.assets!.ensureNavigation(), ui.assets!.ensureProfile()]);
    if (request === assetRequest) ui.navigation(section);
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareTrophyWorld() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING TROPHY ROAD');
  try {
    await Promise.all([ui.assets!.ensureTrophyWorld(), ui.assets!.ensureRewards()]);
    if (store.value.progression?.nativeDeliveries?.some(receipt => receipt.stage === 'opening')) await ui.assets!.ensureStarrOpening();
    if (request === assetRequest) ui.trophies();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareShop() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING SHOP');
  try {
    await ui.assets!.ensureShop();
    if (request === assetRequest) ui.shop();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareClub() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING CLUBS');
  try {
    await ui.assets!.ensureClub();
    if (request === assetRequest) ui.club();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareBuffies() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING BUFFIES');
  try {
    await Promise.all([ui.assets!.ensureBuffies(), ui.assets!.ensureBuffiesDelivery()]);
    if (request === assetRequest) ui.buffies();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareRecruitRoad() {
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING STARR ROAD');
  try {
    await Promise.all([ui.assets!.ensureRecruitRoad(), ui.assets!.ensureTrophyWorld()]);
    if (request === assetRequest) ui.recruitRoad();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

async function prepareQuests() {
  if (!dailyQuestsUnlocked(store.value.progression)) { ui.questsLocked(); return; }
  const request = ++assetRequest;
  assetLoading = true; ui.busy('LOADING QUESTS');
  try {
    await ui.assets!.ensureQuests();
    if (request === assetRequest) ui.quests();
  } catch (error) {
    if (request === assetRequest) ui.loadFailure(error instanceof Error ? error.message : String(error));
  } finally { if (request === assetRequest) { assetLoading = false; ui.busy(); } }
}

function togglePause() {
  if (screen !== 'match') { ui.back(); return; }
  paused = !paused;
  input.reset(); input.active = !paused&&!ui.combatIntro;
  if (paused) { ui.pause(); audio.pause(); }
  else { ui.close();lastFrame=performance.now(); audio.apply(); }
}

function handleAction(action: string, value: string) {
  if (action === 'wallet-update') { ui.resize(mapMakerSession?.draft ? mapMakerSession.arena() : friendlyRoom ? friendlyPlan(friendlyRoom, data).arena : currentArena()); refreshHomeTrophyRewards(); return; }
  audio.unlock();
  if (action === 'navigation-sound') { audio.effect(value); return; }
  if (action === 'result-transition') { audio.effect('ui_battle_end_transition'); return; }
  audio.effect(action === 'lobby' || action === 'exit' ? 'Menu_goback' : 'ButtonClick2');
  if (action === 'reload') { location.reload(); return; }
  if (action === 'cancel-load') { if (ui.cancelRankedLoad?.()) return; if (ui.cancelBrawlerSelectorLoad?.()) return; if (ui.cancelModeSelectorLoad?.()) return; if (ui.cancelInboxLoad?.()) return; const restoreEditor = !!mapMakerSession && mapMakerTesting, restoreTry = !!tryReturnBrawler; ++assetRequest; assetLoading = false; ui.cancelLeaderboardLoad = null; ui.cancelLoading(); if (restoreTry) returnFromMatch(); else if (restoreEditor) showMapMaker(); return; }
  if (action === 'ranked') { void prepareRanked(); return; }
  if (action === 'ranked-play' || action === 'ranked-help') { ui.rankedOverview(); return; }
  if (action === 'brawltv-watch') { ui.brawlTVLoadFailure(); return; }
  if (action === 'play') { void startMatch(); return; }
  if (action === 'friendly') { void prepareFriendly(); return; }
  if (action === 'mapmaker') { void prepareMapMaker(); return; }
  if (action === 'mapmaker-play') { if (mapMakerSession?.draft) { mapMakerTesting = true; void startMatch(); } return; }
  if (action === 'mapmaker-leave') { ++assetRequest; assetLoading = false; showLobby(false); return; }
  if (action === 'friendly-leave') { ++assetRequest; assetLoading = false; showLobby(); return; }
  if (action === 'friendly-play') { if (friendlyRoom) void startMatch(); return; }
  if (action === 'friendly-maps') { if (friendlyRoom) void prepareModeSelector(); return; }
  if (action === 'friendly-brawlers') { if (friendlyRoom) void prepareBrawlerSelector(); return; }
  if (action === 'lobby' || action === 'exit') { ++assetRequest; assetLoading = false; returnFromMatch(); return; }
  if (action === 'pause') { togglePause(); return; }
  if (action === 'resume') { paused = false; ui.close(); input.reset(); input.active = !ui.combatIntro;lastFrame=performance.now(); audio.apply(); return; }
  if (action === 'fullscreen') { void fullscreen(); return; }
  if (action === 'super') { input.armSuper(); return; }
  if (action === 'inspect-brawler') {
    void prepareBrawler(value, false);
    return;
  }
  if (action === 'training-brawler' || action === 'practice-brawler') {
    void startMatch(value, action === 'training-brawler' ? 'training' : 'practice');
    return;
  }
  if (action === 'try-brawler') {
    if (data.roster.some(b => b.id === value)) {
      if (friendlyRoom) friendlyRoom = setFriendlyBrawler(friendlyRoom, data, value);
      void startMatch(value, 'practice');
    }
    return;
  }
  if (action === 'brawler') { void prepareBrawler(friendlyRoom?.brawlerId ?? store.value.selected, false); return; }
  if (action === 'skin-selector') { void prepareSkinSelector(); return; }
  if (action.startsWith('toggle:')) {
    const setting = action.slice(7);
    if (setting === 'music' || setting === 'sound') { store.value[setting] = !store.value[setting]; store.save(); applyAudio(); ui.settings(); }
    return;
  }
  if (action.startsWith('settings-audio:')) {
    const [, channel, raw] = action.split(':');
    if ((channel === 'sound' || channel === 'music') && (raw === '0' || raw === '100')) {
      setSettingsAudioValue(channel, Number(raw));
      store.save(); applyAudio(); ui.refreshSettingsAudio();
    }
    return;
  }
  if (action === 'settings-haptics') {
    store.value.haptics = !store.value.haptics;
    store.save(); ui.refreshSettingsAudio();
    if (store.value.haptics) navigator.vibrate?.(20);
    return;
  }
  if (action === 'select') {
    void prepareBrawler(value, true);
    return;
  }
  if (action === 'cycle') {
    const index = data.roster.findIndex(b => b.id === (friendlyRoom?.brawlerId ?? store.value.selected));
    void prepareBrawler(data.roster[(index + Number(value) + data.roster.length) % data.roster.length].id, true);
    return;
  }
  if (action === 'mode') {
    if (!['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'].includes(value)) return;
    if (friendlyRoom) { const arena = data.maps.find(map => map.GameModeVariation === value); if (arena) { friendlyRoom = setFriendlyMap(friendlyRoom, data, arena.Name); showFriendly(); void prepareModeSelector(); } return; }
    if (!modeUnlocked(value as Mode, store.value.progression)) { void prepareTrophyWorld(); return; }
    store.value.mode = value as Mode;
    store.value.arena = '';
    ui.lobby(currentArena()); store.save(); void prepareModeSelector();
    return;
  }
  if (action === 'event') {
    const arena = data.maps.find(m => m.Name === value);
    if (friendlyRoom) { if (arena) { friendlyRoom = setFriendlyMap(friendlyRoom, data, arena.Name); showFriendly(); } return; }
    if (arena && !modeUnlocked(arena.GameModeVariation, store.value.progression)) { void prepareTrophyWorld(); return; }
    if (arena) { store.value.mode = arena.GameModeVariation; store.value.arena = arena.Name; showLobby(); }
    return;
  }
  if (action === 'arena') {
    if (friendlyRoom) { if (data.maps.some(map => map.Name === value)) { friendlyRoom = setFriendlyMap(friendlyRoom, data, value); showFriendly(); } return; }
    if (!data.maps.some(m => m.Name === value && m.GameModeVariation === store.value.mode)) return;
    store.value.arena = value;
    store.save(); ui.lobby(currentArena());
    return;
  }
  if (action === 'difficulty') {
    store.value.difficulty = store.value.difficulty === 'Easy' ? 'Normal' : store.value.difficulty === 'Normal' ? 'Hard' : 'Easy';
    store.save(); ui.lobby(currentArena());
    return;
  }
  if (action === 'rename') {
    store.value.name = value.trim().slice(0, 16) || 'Player';
    store.save(); ui.lobby(currentArena()); ui.profile();
    return;
  }
  if (action.startsWith('setting:')) {
    const key = action.slice(8);
    if (key === 'music' || key === 'sound') store.value[key] = value === 'true';
    if (key === 'volume' && Number.isFinite(Number(value))) {
      store.value.volume = Math.max(0, Math.min(1, Number(value)));
      store.value.soundVolume = store.value.musicVolume = store.value.volume;
    }
    if ((key === 'soundVolume' || key === 'musicVolume') && Number.isFinite(Number(value))) {
      setSettingsAudioValue(key === 'soundVolume' ? 'sound' : 'music', Number(value));
    }
    if (key === 'difficulty' && ['Easy', 'Normal', 'Hard'].includes(value)) store.value.difficulty = value as typeof store.value.difficulty;
    store.save(); applyAudio();
    return;
  }
  if (action === 'brawlers') void prepareBrawlerSelector();
  if (action === 'profile-favorite') void prepareBrawlerSelector('profile-favorites');
  if (action === 'menu') ui.menu();
  if (action === 'ranked-leaderboards') { void prepareLeaderboards(true); return; }
  if (action === 'ranked-brawltv') { ui.navigationUnavailable('brawltv'); return; }
  if (action === 'ranked-esports') { void prepareLobbyFeed('esports'); return; }
  if (action === 'leaderboards') { void prepareLeaderboards(); return; }
  if (action === 'catalogue-equip') {
    const request=++assetRequest,owner=ui.assetLoadOwner;
    assetLoading=true;ui.busy('LOADING SKIN');
    void (async()=>{
      try {
        const {loadSkinCatalogue}=await import('./platform/profile/equipped-skin');
        const catalogue=await loadSkinCatalogue();
        const brawler=catalogue.roster.find(row=>row.skins.some(skin=>skin.name===value));
        if(!brawler)throw new Error('Catalogue skin is unresolved');
        await Promise.all([library.ensure([brawler.id]),ui.assets?.ensureBrawlerDetails()]);
        if(request!==assetRequest||owner!==ui.assetLoadOwner)return;
        await equipBrawlerSkin(brawler.id,value);
      } catch(error){if(request===assetRequest&&owner===ui.assetLoadOwner)ui.loadFailure(error instanceof Error?error.message:String(error));}
      finally {if(request===assetRequest){assetLoading=false;ui.busy();}}
    })();
    return;
  }
  if (action === 'inbox' || action === 'navigation-unavailable:inbox') { void prepareInbox(); return; }
  if (action === 'friends' || action === 'team') { void prepareNavigation(action); return; }
  if (action === 'shop') { void prepareShop(); return; }
  if (action.startsWith('navigation-unavailable:')) { ui.navigationUnavailable(action.slice(23)); return; }
  if (action === 'team-create-unavailable') { ui.teamCreationUnavailable(); return; }
  if (['team-share-unavailable', 'team-qr-unavailable'].includes(action)) { ui.teamCreationUnavailable(); return; }
  if (action === 'modes') void prepareModeSelector();
  if (action === 'settings') { void prepareSettings(); return; }
  if (action === 'event-info') {
    const arena = currentArena(), owner = ui.leaderboardOwner;
    void Promise.all([ui.assets!.ensureInterfaceCorrections(), ui.assets!.ensureEventMapTiles(), ui.assets!.ensureBattlelog()]).then(() => {
      if (ui.leaderboardOwner === owner && screen === 'lobby' && currentArena().Name === arena.Name) ui.eventInfo(arena);
    }).catch(error => { if (ui.leaderboardOwner === owner && screen === 'lobby') ui.loadFailure(error instanceof Error ? error.message : String(error)); });
    return;
  }
  if (action === 'history') void prepareBattlelog();
  if (action === 'news' || action === 'esports') { void prepareLobbyFeed(action); return; }
  if (action === 'pass-information') { void preparePassInformation(); return; }
  if (action === 'trophy-records') { void prepareRecords(); return; }
  if (action === 'profile') void prepareProfile();
  if (action === 'profile-favorite-select' && data.roster.some(b => b.id === value)) void prepareProfile(value);
  if (action === 'trophies') void prepareTrophyWorld();
  if (action === 'collection') void prepareRecruitRoad();
  if (action === 'credits') ui.credits();
  if (action === 'quests') void prepareQuests();
  if (action === 'club') void prepareClub();
  if (action === 'buffies') void prepareBuffies();
  if (action === 'pass') { void preparePassScreen(); return; }
}

function frame(now: number) {
  if (graphicsFailed) return;
  animation = requestAnimationFrame(frame);
  if (document.hidden) { lastFrame = now; framePerformance.resetWindow(); performanceContext = ''; return; }
  const elapsed=Math.max(0,(now-(lastFrame||now))/1000);
  const dt = Math.min(CONFIG.maxFrame, elapsed);
  lastFrame = now;
  if (!renderer) return;
  nativeMotion.setPaused(screen === 'match');
  ui.updateShopBackground(now, screen === 'match', nativeMotion.diagnostics.reduced);
  const cover = ui.mainSceneCover;
  const activeRender = !assetLoading && !paused && !cover && !ui.combatIntro && screen !== 'loading';
  const timingContext = screen + (activeRender ? ':render' : ':ui');
  if (timingContext !== performanceContext) {
    framePerformance.resetWindow();
    performanceContext = timingContext;
  } else {
    const stats = framePerformance.record(elapsed * 1000, autoResolution && activeRender);
    if (stats) {
      if (autoResolution && activeRender) renderer.setResolutionScale(stats.scale);
      if (performanceOverlay) performanceOverlay.textContent = [
        `FPS ${stats.fps.toFixed(1)}  |  P95 ${stats.p95Ms.toFixed(1)} ms`,
        `Max ${stats.maxMs.toFixed(1)} ms  |  spikes ≥50 ms: ${stats.stalls}`,
        `Render ${Math.round(stats.scale * 100)}%  |  DPR ${renderer.renderPixelRatio.toFixed(2)}${autoResolution ? '  AUTO' : '  FIXED'}`,
      ].join('\n');
    }
  }
  nativeMotion.setVisibleScope(cover);
  const heroVisible = !!heroBackground && ui.heroBrawlerId === heroBackground.brawlerId;
  if (heroBackground) {
    heroBackground.host.hidden = !heroVisible;
    heroBackground.canvas.update(now, screen === 'match', !heroVisible, nativeMotion.diagnostics.reduced);
    heroBackground.panel?.update(now, heroVisible);
  }
  lobbyBackgroundCanvas?.update(now, screen === 'match', !!cover || heroVisible, nativeMotion.diagnostics.reduced);
  if (lobbyBackgroundFailed) return;
  if (!paused || !match) pausedDraw = null;
  if (!match && cover) return;
  const state = input.read();
  if(match&&ui.combatIntro){
    try{
      const sample=ui.combatIntro.update(paused?0:elapsed);
      if(sample.finished){
        match.introPresented=true;renderer.introActors.clear();ui.match(match);
        input.reset();input.active=!paused;accumulator=0;audio.setState('battle');
        renderer.render(0,match,null,false,false);
      }else renderer.introActors.render(ui.combatIntro.surfaces,paused?0:elapsed,viewport().scale);
      // The intro is opaque; don't render the hidden arena every frame.
    }catch(error){showLobby();ui.loadFailure(error instanceof Error?error.message:String(error));}
    return;
  }
  if (match && !paused && !match.result) {
    accumulator = Math.min(accumulator + dt, RULES.tick * CONFIG.maxSteps);
    while (accumulator >= RULES.tick) {
      match.step(RULES.tick, state);
      input.consume(state);
      accumulator -= RULES.tick;
    }
    for (const event of match.events) if (event.id > lastShot) {
      lastShot = event.id;
      if (event.type === 'goal') {
        audio.effect(data.brawlBall!.mode[event.team === match.player.team ? 'ScoreSfx' : 'OpponentScoreSfx']);
        audio.effect(data.brawlBall!.mode.ScoreVO);
      }
      if (event.type === 'overtime') audio.effect(data.brawlBall!.mode.OvertimeVO);
      if (event.type === 'shot' && event.team === match.player.team && event.visual?.kind !== 'skill' && event.visual?.kind !== 'attack') audio.shot();
    }
  }
  const frozenDrawing = paused && match && pausedDraw?.match === match && pausedDraw.revision === renderer.drawingBufferRevision;
  if (!frozenDrawing) {
    renderer.render(paused ? 0 : dt, match, match ? resolveAimPoint(match.player, state.aim, state.aimOffset) : state.aim, input.aiming, input.superAim);
    if (paused && match) pausedDraw = { match, revision: renderer.drawingBufferRevision };
  }
  if (match) {
    if (!frozenDrawing) ui.updateMatch(match, input.superAim, p => {
      const projected = hudProjection.set(p.x, p.y, p.z).project(renderer!.camera);
      return { x: (projected.x * 0.5 + 0.5) * innerWidth, y: (-projected.y * 0.5 + 0.5) * innerHeight };
    }, paused);
    if (match.result && screen === 'match') {
      const result = match.result;
      const saved = !result.ranked || store.complete(result, match.player.brawler.id, { arena: match.arena.Name, fighters: match.fighters }) === true;
      const finished = match;
      renderer.leaveMatch();
      ui.results(result, finished.player.brawler, finished.fighters);
      input.active = false; input.reset();
      match = null; screen = 'result';
      audio.setState('menu');
      audio.effect(`ui_battle_end_${result.team === -1 && result.mode !== 'Showdown' ? 'draw' : result.victory ? 'victory' : 'defeat'}`);
      if (!saved) ui.matchSaveFailure();
    }
  }
}

async function boot() {
  const empty: GameData = { build: { version: '', sha: '' }, roster: [], maps: [], tiles: [], globals: [], areas: [], pets: [], themes: [], environmentModels: {} };
  ui = new AppUI(root, store, empty, new Map());
  ui.onAction = handleAction;
  ui.loading(1, 'Opening the arena…');
  data = await loadGameData();
  if (!data.roster.length || !data.maps.length || !data.tiles.length) throw new Error('Game data is incomplete. Re-extract the supplied APK.');
  if (!data.roster.some(b => b.id === store.value.selected)) store.value.selected = data.roster[0].id;
  if (!modeUnlocked(store.value.mode, store.value.progression) || !data.maps.some(m => m.GameModeVariation === store.value.mode)) store.value.mode = CONFIG.defaultMode;
  const [assets] = await Promise.all([NativeAssets.load(data, LOCAL_LOBBY_THEME), audio.load(data.build)]);
  const menuMusic = lobbyThemeMusic(LOCAL_LOBBY_THEME);
  if (menuMusic) audio.setMenuMusic(menuMusic);
  await document.fonts.load('20px Lilita');
  const background = document.createElement('div');
  background.id = 'native-background';
  document.body.prepend(background);
  if (assets.lobbyTheme === 'Thunderfrogs') {
    const source = assets.lobbyBackdropSource();
    lobbyBackgroundCanvas = await LobbyBackgroundCanvas.create(background, source.data, source.root,
      error => { lobbyBackgroundFailed = true; cancelAnimationFrame(animation); console.error(error); ui.failure(error.message); });
  } else {
    background.innerHTML = assets.backdrop('lobby');
    window.addEventListener('resize', () => { background.innerHTML = assets.backdrop('lobby'); });
  }
  ui.dispose();
  ui = new AppUI(root, store, empty, new Map(), assets.ui, assets);
  ui.onAction = handleAction;
  const loadingArtwork = await prepareThemedLoadingArtwork(assets.loading);
  if (assets.lobbyTheme === 'Thunderfrogs') {
    const gpuLoading = await ThemedLoadingCanvas.create(assets.loading);
    if (gpuLoading) ui.setLoadingArtwork(gpuLoading);
  }
  ui.loading(5);
  await Promise.all([library.load(data, (loaded, total) => ui.loading(5 + loaded / total * 90), store.value.selected), prepareHomeTrophyRewards(assets, store)]);
  renderer = new GameRenderer(canvas, labels, library, assets);
  await prepareEquippedSkin(store.value.selected);
  renderer.effectGraphics.setSoundHandler(name => audio.effect(name));
  renderer.effectGraphics.setStudioSoundHandler(reference => { audio.studio.play(reference); });
  renderer.makePortraits(data.roster);
  ui.dispose();
  ui.root.replaceChildren();
  ui = new AppUI(root, store, data, renderer.portraits, assets.ui, assets);
  ui.onAction = handleAction;
  ui.onCloseBrawler = () => { if (friendlyRoom) renderer!.showResults([]); else renderer!.select(data.roster.find(b => b.id === store.value.selected)!); };
  ui.onCloseProfile = () => renderer!.select(data.roster.find(b => b.id === store.value.selected)!);
  ui.onRewardSound = name => audio.effect(name);
  ui.onIntroSound=name=>{audio.intro(name);if(name==='Slugfest_go'&&match)audio.voice(match.player.brawler.id,'StartSoundVO');};
  ui.onResultsLayout = slots => renderer!.showResults(slots);
  input = new InputController(canvas, (x, y) => renderer!.screenToWorld(x, y), () => match?.player ?? null, () => !!match && !paused && match.player.hp > 0 && match.player.superCharge >= 1);
  input.onPause = () => { if (ui.cancelBrawlerSelectorLoad?.()) return; if (ui.cancelModeSelectorLoad?.()) return; if (ui.cancelInboxLoad?.()) return; if (assetLoading) { ++assetRequest; assetLoading = false; ui.cancelLoading(); if (tryReturnBrawler) returnFromMatch(); } else togglePause(); };
  input.onFullscreen = () => void fullscreen();
  window.addEventListener('resize', () => ui.resize(screen === 'lobby' ? mapMakerSession?.draft ? mapMakerSession.arena() : friendlyRoom ? friendlyPlan(friendlyRoom, data).arena : currentArena() : undefined));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (screen === 'match' && !paused) togglePause(); audio.pause(); } else if (!paused) audio.apply(); });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    if (graphicsFailed) return;
    graphicsFailed = true;
    stopLobbyPreload?.();
    ++assetRequest; assetLoading = false; tryReturnBrawler = null;
    paused = true; match = null; screen = 'loading'; pausedDraw = null;
    cancelAnimationFrame(animation);
    input.reset(); input.active = false; audio.pause();
    ui.close();
    ui.failure('The graphics context was lost. Reload to restore the arena.');
    renderer!.leaveMatch();
    nativeMotion.dispose();
    disposeHeroBackground();
    lobbyBackgroundCanvas?.dispose(); lobbyBackgroundCanvas = null;
  });
  applyAudio(); showLobby();
  stopLobbyPreload = preloadLobby(root, assets, () => screen === 'lobby' && !assetLoading && !graphicsFailed);
  for (const image of loadingArtwork) image.removeAttribute('src');
  animation = requestAnimationFrame(frame);
  ui.onClawSound = name => { const handle = audio.effect(name); return handle ? { stop: () => audio.stopEffect(handle), playing: () => !handle.paused && !handle.ended } : undefined; };
  ui.clawModels = library;
  if (import.meta.env.DEV) Object.defineProperty(window, '__brawl', { value: { get mapMaker() { return mapMakerSession; }, get friendly() { return friendlyRoom; }, get match() { return match; }, get screen() { return screen; }, get paused() { return paused; }, get ui() { return ui; }, get assets() { return ui.assets; }, get diagnostics() { return renderer?.diagnostics; }, get renderer() { return renderer; }, nativeMotion, library, store, audio } });
}

window.addEventListener('beforeunload', () => { stopLobbyPreload?.(); skinRequests.dispose(); if (trainingRequest) void trainingRequest.then(value => value.actors.dispose(), () => {}); if (cannonRequest) void cannonRequest.then(value => { value.actors.dispose(); value.sources.dispose(); }, () => {}); lobbyBackgroundCanvas?.dispose(); ui?.dispose(); nativeMotion.dispose(); cancelAnimationFrame(animation); input?.dispose(); audio.dispose(); renderer?.dispose(); ui?.assets?.releaseStarrDrop(); ui?.assets?.releaseCombatControls(); ui?.assets?.releaseFighterLabels(); ui?.assets?.releaseCombatHud(); ui?.assets?.releaseCombatIntro(); ui?.assets?.releaseBuffiesActors(); });
void boot().catch(error => {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  if (ui) ui.failure(message);
  else root.textContent = message;
});
