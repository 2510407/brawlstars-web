import { acceptNativeDelivery, acknowledgeNativeOpening, acknowledgeNativeReward, acknowledgeReward, claimReward, claimTrophyStarrDelivery, readProgression, type Progression } from '../progression/progression';
import { nativeHex } from '../data/native-delivery';
import { withProfileCommitLock } from './profile-commit-lock';
import { LOCAL_SKIN_UNLOCK_POLICY, readSkinProfile, type ExplicitSkinPossession, type LocalSkinUnlockPolicy, type SkinPreferences } from './skin-profile';
import { prepareBuffiesNotification, readBuffiesInbox, type BuffiesDeliveryCatalogue, type BuffiesInbox } from '../progression/buffies-delivery';
import { finishLocalBuffies, prepareLocalBuffies, readLocalBuffies, recordLocalBuffiesNotification, type LocalBuffiesAccount } from '../progression/buffies-local';
import type { BuffiesNotificationAction } from '../progression/buffies-notification-phase';
import type { Row } from '../../game/core/types';
import type { Difficulty, Fighter, MatchResult, Mode } from '../../game/core/types';
import { matchParticipants, readHistoryEntry, type HistoryEntry } from './history';

const STORAGE_KEY = 'brawlstars.dev.profile.v1';
const MAX_HISTORY = 30;
export const PROFILE_POLICY = { nameLength: 16, defaultFavorite: 'shelly' } as const;
export const SOCIAL_POLICY = { muteDurationsMs: [60 * 60_000, 24 * 60 * 60_000, 30 * 24 * 60 * 60_000] } as const;
export interface ProfileStatistics { highestTrophies: number | null; wins3v3: number | null; winsShowdown: number | null }
export interface CollectionPreferences {
  questsEnabled: boolean;
  favoritesEnabled: boolean;
  favoriteBrawlerIds: string[];
}
export function collectionPreferences(value: unknown): CollectionPreferences {
  const record = value && typeof value === 'object' ? value as Partial<CollectionPreferences> : {};
  const favoriteBrawlerIds = Array.isArray(record.favoriteBrawlerIds)
    ? [...new Set(record.favoriteBrawlerIds.filter((id): id is string => typeof id === 'string' && /^[a-z0-9.]+$/.test(id)))]
    : [];
  return { questsEnabled: record.questsEnabled === true, favoritesEnabled: record.favoritesEnabled === true, favoriteBrawlerIds };
}
export interface SocialPreferences { blockFriendRequests: boolean; muteChat: boolean; muteFriends: -1 | 0 | 1 | 2; muteRecent: -1 | 0 | 1 | 2; friendsMutedUntil: number; recentMutedUntil: number }
export function socialPreferences(value: unknown, now = Date.now()): SocialPreferences {
  const record = value && typeof value === 'object' ? value as Partial<SocialPreferences> : {};
  const choice = (n: unknown): SocialPreferences['muteFriends'] => n === 0 || n === 1 || n === 2 ? n : -1;
  const deadline = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > now ? n : 0;
  const friendsMutedUntil = choice(record.muteFriends) >= 0 ? deadline(record.friendsMutedUntil) : 0;
  const recentMutedUntil = choice(record.muteRecent) >= 0 ? deadline(record.recentMutedUntil) : 0;
  return { blockFriendRequests: record.blockFriendRequests === true, muteChat: record.muteChat === true, muteFriends: friendsMutedUntil ? choice(record.muteFriends) : -1, muteRecent: recentMutedUntil ? choice(record.muteRecent) : -1, friendsMutedUntil, recentMutedUntil };
}
export function confirmSocialPreferences(draft: SocialPreferences, previous: unknown, now = Date.now()): SocialPreferences {
  const old = socialPreferences(previous, now), next = { ...draft };
  for (const [key, until] of [['muteFriends', 'friendsMutedUntil'], ['muteRecent', 'recentMutedUntil']] as const) {
    next[until] = draft[key] === -1 ? 0 : draft[key] === old[key] ? old[until] : now + SOCIAL_POLICY.muteDurationsMs[draft[key]];
  }
  return socialPreferences(next, now);
}
const counter = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function recoverProfileStatistics(profile: Pick<Profile, 'history' | 'played' | 'wins' | 'trophies'>): ProfileStatistics {
  const unknown = { highestTrophies: null, wins3v3: null, winsShowdown: null };
  if (profile.played !== profile.history.length || profile.wins !== profile.history.filter(entry => entry.victory).length) return unknown;
  const trophies: Record<string, number> = {};
  let highestTrophies = 0;
  for (const entry of [...profile.history].reverse()) {
    trophies[entry.brawler] = Math.max(0, (trophies[entry.brawler] ?? 0) + entry.trophyChange);
    highestTrophies = Math.max(highestTrophies, Object.values(trophies).reduce((sum, n) => sum + n, 0));
  }
  const consistent = [...new Set([...Object.keys(trophies), ...Object.keys(profile.trophies)])].every(id => (trophies[id] ?? 0) === (profile.trophies[id] ?? 0));
  return { highestTrophies: consistent ? highestTrophies : null, wins3v3: profile.history.filter(entry => entry.victory && entry.mode !== 'Showdown').length, winsShowdown: profile.history.filter(entry => entry.victory && entry.mode === 'Showdown').length };
}

export interface Profile {
  localSkinUnlockPolicy?: LocalSkinUnlockPolicy;
  skinPossession?: ExplicitSkinPossession;
  skinPreferences?: SkinPreferences;
  version: 1;
  name: string;
  selected: string;
  mode: Mode;
  arena: string;
  difficulty: Difficulty;
  trophies: Record<string, number>;
  wins: number;
  played: number;
  sound: boolean;
  music: boolean;
  haptics?: boolean;
  soundVolume?: number;
  musicVolume?: number;
  volume: number;
  history: HistoryEntry[];
  favorite: string;
  collectionPreferences: CollectionPreferences;
  statistics: ProfileStatistics;
  social?: SocialPreferences;
  progression?: Progression | null;
  buffiesInbox?: BuffiesInbox | null;
  localBuffies?: LocalBuffiesAccount | null;
}

export class ProfileStore {
  value: Profile;
  storageAvailable = true;
  private storageSnapshot: string | null = null;

  constructor() {
    const defaults: Profile = { version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal', trophies: {}, wins: 0, played: 0, sound: true, music: true, volume: 0.35, soundVolume: 0.35, musicVolume: 0.35, history: [], favorite: PROFILE_POLICY.defaultFavorite, collectionPreferences: collectionPreferences(undefined), localSkinUnlockPolicy: LOCAL_SKIN_UNLOCK_POLICY, statistics: { highestTrophies: 0, wins3v3: 0, winsShowdown: 0 } };
    defaults.progression = readProgression(undefined);
    defaults.buffiesInbox = readBuffiesInbox(undefined);
    defaults.localBuffies = readLocalBuffies(undefined);
    defaults.social = socialPreferences(undefined);
    this.value = defaults;
    try {
      this.storageSnapshot = localStorage.getItem(STORAGE_KEY);
      const saved: unknown = JSON.parse(this.storageSnapshot ?? 'null');
      if (saved && typeof saved === 'object' && 'version' in saved && saved.version === 1) {
        const record = saved as Partial<Profile>;
        const validVolume = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
        const clampVolume = (value: number) => Math.max(0, Math.min(1, value));
        const legacyVolume = validVolume(record.volume) ? clampVolume(record.volume) : defaults.volume;
        this.value = { ...defaults, name: typeof record.name === 'string' ? record.name.slice(0, 16) : defaults.name, selected: typeof record.selected === 'string' ? record.selected : defaults.selected, mode: ['GemGrab', 'Showdown', 'Bounty', 'BrawlBall'].includes(record.mode ?? '') ? record.mode! : defaults.mode, arena: typeof record.arena === 'string' ? record.arena : '', difficulty: ['Easy', 'Normal', 'Hard'].includes(record.difficulty ?? '') ? record.difficulty! : 'Normal', trophies: Object.fromEntries(Object.entries(record.trophies ?? {}).filter(([key, value]) => /^[a-z0-9.]+$/.test(key) && typeof value === 'number' && Number.isFinite(value) && value >= 0).map(([key, value]) => [key, Math.floor(value)])), wins: counter(record.wins) ? Math.max(0, Math.floor(record.wins)) : 0, played: counter(record.played) ? Math.max(0, Math.floor(record.played)) : 0, sound: record.sound !== false, music: record.music !== false, haptics: record.haptics === true, volume: legacyVolume, soundVolume: validVolume(record.soundVolume) ? clampVolume(record.soundVolume) : legacyVolume, musicVolume: validVolume(record.musicVolume) ? clampVolume(record.musicVolume) : legacyVolume, history: Array.isArray(record.history) ? record.history.map(readHistoryEntry).filter((entry): entry is HistoryEntry => entry !== null).slice(0, MAX_HISTORY) : [] };
        this.value.favorite = typeof record.favorite === 'string' ? record.favorite : PROFILE_POLICY.defaultFavorite;
        this.value.collectionPreferences = collectionPreferences(record.collectionPreferences);
        Object.assign(this.value, readSkinProfile(record));
        this.value.social = socialPreferences(record.social);
        this.value.progression = readProgression(record.progression);
        this.value.buffiesInbox = readBuffiesInbox(record.buffiesInbox);
        this.value.localBuffies = readLocalBuffies(record.localBuffies);
        const recovered = recoverProfileStatistics(this.value);
        this.value.statistics = Object.fromEntries(Object.entries(recovered).map(([key, fallback]) => [key, counter(record.statistics?.[key as keyof ProfileStatistics]) ? record.statistics![key as keyof ProfileStatistics] : record.statistics?.[key as keyof ProfileStatistics] === null ? null : fallback])) as unknown as ProfileStatistics;
        const stats = this.value.statistics;
        if (stats.highestTrophies !== null && stats.highestTrophies < this.trophies) stats.highestTrophies = null;
        if (stats.wins3v3 !== null && stats.wins3v3 > this.value.wins) stats.wins3v3 = null;
        if (stats.winsShowdown !== null && stats.winsShowdown > this.value.wins) stats.winsShowdown = null;
        if (stats.wins3v3 !== null && stats.winsShowdown !== null && stats.wins3v3 + stats.winsShowdown !== this.value.wins) { stats.wins3v3 = null; stats.winsShowdown = null; }
      }
    } catch { this.storageAvailable = false; }
  }

  get trophies() { return Object.values(this.value.trophies).reduce((sum, n) => sum + n, 0); }
  save() {
    return this.persist(this.value);
  }

  saveSocialPreferences(draft: SocialPreferences, now = Date.now()) {
    const next = { ...this.value, social: confirmSocialPreferences(draft, this.value.social, now) };
    if (!this.persist(next)) return false;
    this.value = next;
    return true;
  }

  private persist(profile: Profile) {
    try {
      if (localStorage.getItem(STORAGE_KEY) !== this.storageSnapshot) {
        this.storageAvailable = false;
        return false;
      }
      const serialized = JSON.stringify(profile);
      localStorage.setItem(STORAGE_KEY, serialized);
      this.storageSnapshot = serialized;
      this.storageAvailable = true;
      return true;
    } catch {
      this.storageAvailable = false;
      return false;
    }
  }
  async claimTrophyReward(milestones: readonly Row[], index: number) {
    const snapshot = structuredClone(milestones);
    return this.commitProgression(() => claimReward(this.value.progression, snapshot, index, this.value.statistics.highestTrophies));
  }
  async acknowledgeTrophyReward(milestones: readonly Row[], index: number) {
    const snapshot = structuredClone(milestones);
    return this.commitProgression(() => acknowledgeReward(this.value.progression, snapshot, index));
  }
  async receiveNativeDelivery(milestones: readonly Row[], key: string, opening: Uint8Array, collections: Uint8Array[]) {
    const source = { opening: nativeHex(opening), collections: collections.map(nativeHex) };
    return this.commitProgression(() => acceptNativeDelivery(this.value.progression, milestones, key, source));
  }
  async receiveTrophyStarrDelivery(milestones: readonly Row[], index: number, opening: Uint8Array, collections: Uint8Array[]) {
    const source = { opening: nativeHex(opening), collections: collections.map(nativeHex) };
    return this.commitProgression(() => claimTrophyStarrDelivery(this.value.progression, milestones, index, this.value.statistics.highestTrophies, source));
  }
  async acknowledgeNativeOpening(milestones: readonly Row[], key: string) {
    return this.commitProgression(() => acknowledgeNativeOpening(this.value.progression, milestones, key));
  }
  async acknowledgeNativeReward(milestones: readonly Row[], key: string, rewardIndex: number) {
    return this.commitProgression(() => acknowledgeNativeReward(this.value.progression, milestones, key, rewardIndex));
  }
  async receiveBuffiesNotification(catalogue: BuffiesDeliveryCatalogue, bytes: Uint8Array) {
    const source = nativeHex(bytes), snapshot = structuredClone(catalogue);
    return this.commitProfile(() => ({ ...this.value, buffiesInbox: prepareBuffiesNotification(this.value.buffiesInbox, source, snapshot) }));
  }
  async beginLocalBuffiesDraw(catalogue: BuffiesDeliveryCatalogue, machine: string,
    prepare: (result: ReturnType<typeof prepareLocalBuffies>['result']) => Promise<void>, isCurrent: () => boolean = () => true) {
    const snapshot = structuredClone(catalogue), previous = JSON.stringify(this.value.localBuffies);
    const plan = prepareLocalBuffies(this.value.localBuffies, machine, snapshot, () => crypto.getRandomValues(new Uint32Array(1))[0]);
    await prepare(plan.result);
    await this.commitProfile(() => {
      if (!isCurrent()) throw new Error('Claw preparation was cancelled');
      if (JSON.stringify(this.value.localBuffies) !== previous) throw new Error('Another Buffies draw already changed this profile');
      return { ...this.value, localBuffies: plan.account };
    });
    return plan.result;
  }
  async finishLocalBuffiesDraw(catalogue: BuffiesDeliveryCatalogue, bytes: Uint8Array) {
    const snapshot = structuredClone(catalogue), source = nativeHex(bytes);
    await this.commitProfile(() => ({ ...this.value, localBuffies: finishLocalBuffies(this.value.localBuffies, source, snapshot) }));
  }
  async recordLocalBuffiesNotification(catalogue: BuffiesDeliveryCatalogue, bytes: Uint8Array, action: BuffiesNotificationAction) {
    const snapshot = structuredClone(catalogue), source = nativeHex(bytes), command = { ...action };
    await this.commitProfile(() => ({ ...this.value, localBuffies: recordLocalBuffiesNotification(this.value.localBuffies, source, command, snapshot) }));
  }
  private async commitProgression(update: () => Progression) {
    return this.commitProfile(() => ({ ...this.value, progression: update() }));
  }
  private async commitProfile(update: () => Profile) {
    const commit = () => {
      const next = update();
      if (localStorage.getItem(STORAGE_KEY) !== this.storageSnapshot) throw new Error('This profile changed in another tab. Reload before collecting.');
      const serialized = JSON.stringify(next);
      if (serialized === JSON.stringify(this.value)) return;
      if (serialized === this.storageSnapshot) return;
      try { localStorage.setItem(STORAGE_KEY, serialized); }
      catch { this.storageAvailable = false; throw new Error('Could not save the profile change. No balances or rewards were changed.'); }
      this.storageSnapshot = serialized; this.storageAvailable = true; this.value = next;
    };
    await withProfileCommitLock(STORAGE_KEY, commit);
  }
  complete(result: MatchResult, brawler: string, context?: { arena: string; fighters: readonly Fighter[] }) {
    if (!result.ranked) return;
    const old = this.value.trophies[brawler] ?? 0;
    const entry = readHistoryEntry({ ...result, brawler, date: new Date().toISOString(), ...(context ? { arena: context.arena, participants: matchParticipants(context.fighters, old) } : {}) });
    if (!entry) throw new Error('Local match result is invalid; profile was not changed');
    const updatedTrophies = Math.max(0, old + result.trophyChange);
    const stats = { ...this.value.statistics };
    if (stats.highestTrophies !== null) stats.highestTrophies = Math.max(stats.highestTrophies, this.trophies - old + updatedTrophies);
    if (result.victory) {
      const key = result.mode === 'Showdown' ? 'winsShowdown' : 'wins3v3';
      if (stats[key] !== null) stats[key]++;
    }
    const next: Profile = {
      ...this.value,
      trophies: { ...this.value.trophies, [brawler]: updatedTrophies },
      played: this.value.played + 1,
      wins: this.value.wins + Number(result.victory),
      statistics: stats,
      history: [entry, ...this.value.history.slice(0, MAX_HISTORY - 1)],
    };
    if (typeof window !== 'undefined' || typeof localStorage !== 'undefined') {
      if (!this.persist(next)) return false;
    }
    this.value = next;
    return true;
  }
}
