import assert from 'node:assert/strict';
import test from 'node:test';
import { ProfileStore, recoverProfileStatistics } from '../../../src/platform/profile/profile';
import type { HistoryEntry } from '../../../src/platform/profile/history';
import { profileBrawlerRows, profileScrollGeometry, profileTrophyTier } from '../../../src/ui/profile/native-profile';
import { LOCAL_SKIN_UNLOCK_POLICY, SKIN_SOURCE_BUILD } from '../../../src/platform/profile/skin-profile';

const entry = (trophyChange: number, victory = true, mode: HistoryEntry['mode'] = 'GemGrab'): HistoryEntry => ({ brawler: 'shelly', trophyChange, victory, mode, rank: 1, kills: 0, duration: 90, team: victory ? 0 : 1, ranked: true, date: '2026-11-24T10:00:00Z' });

test('profile rows follow the native one-row boundary and expanded count', () => {
  for (const count of [0, 1, 5]) {
    assert.equal(profileBrawlerRows(count, 5, false), 1);
    assert.equal(profileBrawlerRows(count, 5, true), 1);
  }
  assert.equal(profileBrawlerRows(6, 5, false), 2);
  assert.equal(profileBrawlerRows(111, 5, false), 2);
  assert.equal(profileBrawlerRows(111, 5, true), 23);
});

test('complete legacy history recovers its peak before losses and mode-specific wins', () => {
  assert.deepEqual(recoverProfileStatistics({ played: 3, wins: 2, trophies: { shelly: 11 }, history: [entry(-5, false), entry(8, true, 'Showdown'), entry(8)] }), { highestTrophies: 16, wins3v3: 1, winsShowdown: 1 });
});

test('truncated history cannot fabricate historic totals; inconsistent trophies leave the peak unknown', () => {
  assert.deepEqual(recoverProfileStatistics({ played: 31, wins: 31, trophies: { shelly: 248 }, history: [entry(8)] }), { highestTrophies: null, wins3v3: null, winsShowdown: null });
  assert.deepEqual(recoverProfileStatistics({ played: 1, wins: 1, trophies: { shelly: 9 }, history: [entry(8)] }), { highestTrophies: null, wins3v3: 1, winsShowdown: 0 });
});

test('persisted peak survives loss and history truncation; invalid completion leaves all profile fields untouched', () => {
  const store = new ProfileStore();
  for (let index = 0; index < 35; index++) store.complete(entry(8), 'shelly');
  store.complete(entry(-5, false), 'shelly');
  assert.equal(store.value.history.length, 30);
  assert.deepEqual(store.value.statistics, { highestTrophies: 280, wins3v3: 35, winsShowdown: 0 });
  const before = JSON.stringify(store.value);
  assert.throws(() => store.complete({ ...entry(8), duration: NaN }, 'shelly'));
  assert.equal(JSON.stringify(store.value), before);
});

test('unknown legacy statistics stay unknown after subsequent matches', () => {
  const store = new ProfileStore();
  store.value.statistics = { highestTrophies: null, wins3v3: null, winsShowdown: null };
  store.complete(entry(8), 'shelly');
  assert.deepEqual(store.value.statistics, { highestTrophies: null, wins3v3: null, winsShowdown: null });
});

test('failed match persistence leaves the profile unchanged and allows a retry', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved: string | null = null;
  let writable = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      if (!writable) throw new Error('Storage quota exceeded');
      saved = value;
    },
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  const store = new ProfileStore();
  const before = structuredClone(store.value);
  assert.equal(store.complete(entry(8), 'shelly'), false);
  assert.deepEqual(store.value, before);
  assert.equal(saved, null);

  writable = true;
  assert.equal(store.complete(entry(8), 'shelly'), true);
  assert.equal(store.value.played, before.played + 1);
  assert.equal(saved, JSON.stringify(store.value));
  assert.deepEqual(new ProfileStore().value.history, store.value.history);
});

test('social confirmation preserves the active profile and draft when storage fails', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved: string | null = null, writable = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { if (!writable) throw new Error('quota'); saved = value; },
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const store = new ProfileStore(), before = structuredClone(store.value);
  const draft = { ...store.value.social!, muteChat: true, muteFriends: 0 as const };
  assert.equal(store.saveSocialPreferences(draft, 1000), false);
  assert.deepEqual(store.value, before);
  assert.equal(draft.friendsMutedUntil, 0);
  writable = true;
  assert.equal(store.saveSocialPreferences(draft, 1000), true);
  assert.equal(store.value.social?.muteChat, true);
  assert.equal(store.value.social?.friendsMutedUntil, 3_601_000);
  assert.deepEqual(JSON.parse(saved!).social, store.value.social);
});

test('collection preference defaults migrate legacy profiles and roundtrip independent favorites', () => {
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved: string | null = JSON.stringify({ version: 1, favorite: 'nita', collectionPreferences: { questsEnabled: 'yes', favoritesEnabled: 1, favoriteBrawlerIds: ['shelly', 'nita', 'shelly', 'bad id', 7, null] } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  } });
  try {
    const loaded = new ProfileStore();
    assert.deepEqual(loaded.value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    assert.deepEqual(loaded.value.collectionPreferences, { questsEnabled: false, favoritesEnabled: false, favoriteBrawlerIds: ['shelly', 'nita'] });
    assert.equal(loaded.value.favorite, 'nita', 'the profile favorite remains a separate single ID');
    loaded.value.collectionPreferences.questsEnabled = true;
    loaded.value.collectionPreferences.favoritesEnabled = true;
    assert.equal(loaded.save(), true);
    const reloaded = new ProfileStore();
    assert.deepEqual(reloaded.value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    assert.deepEqual(reloaded.value.collectionPreferences, { questsEnabled: true, favoritesEnabled: true, favoriteBrawlerIds: ['shelly', 'nita'] });
    assert.equal(reloaded.value.favorite, 'nita');
    saved = JSON.stringify({ version: 1, favorite: 'shelly' });
    assert.deepEqual(new ProfileStore().value.collectionPreferences, { questsEnabled: false, favoritesEnabled: false, favoriteBrawlerIds: [] });
    assert.deepEqual(new ProfileStore().value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    saved = null;
    const fresh = new ProfileStore();
    assert.deepEqual(fresh.value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    assert.equal(fresh.save(), true);
    assert.deepEqual(new ProfileStore().value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
  } finally {
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage); else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('legacy skin selection migrates and roundtrips without claiming inventory or changing favorites/progression', () => {
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const original = {
    version: 1, name: 'Legacy', selected: 'shelly', favorite: 'tara', trophies: { shelly: 175 }, wins: 4, played: 7,
    skinPossession: { sourceBuild: SKIN_SOURCE_BUILD, ownedSkinNames: [] },
    skinPreferences: { selectedSkinByBrawler: { shelly: 'BanditGirlCybernoodles' } },
    progression: { version: 1, build: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', balances: { Coins: 125, PowerPoints: 40, Credits: 0, Bling: 12, Diamonds: 3 }, claimed: [] },
  };
  let saved: string | null = JSON.stringify(original);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  } });
  try {
    const loaded = new ProfileStore();
    assert.deepEqual(loaded.value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    assert.deepEqual(loaded.value.skinPreferences?.selectedSkinByBrawler, { shelly: 'BanditGirlCybernoodles' });
    assert.deepEqual(loaded.value.skinPossession?.ownedSkinNames, []);
    assert.equal(loaded.value.favorite, 'tara');
    assert.equal(loaded.value.progression?.balances.Coins, 125);
    assert.equal(loaded.save(), true);
    const migrated = JSON.parse(saved!);
    assert.deepEqual(migrated.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    assert.deepEqual(migrated.skinPossession, original.skinPossession);
    assert.deepEqual(migrated.skinPreferences, original.skinPreferences);
    assert.equal(migrated.favorite, 'tara');
    assert.equal(migrated.progression.balances.Coins, 125);

    const reloaded = new ProfileStore();
    assert.deepEqual(reloaded.value.localSkinUnlockPolicy, LOCAL_SKIN_UNLOCK_POLICY);
    assert.deepEqual(reloaded.value.skinPreferences?.selectedSkinByBrawler, { shelly: 'BanditGirlCybernoodles' });
    assert.deepEqual(reloaded.value.skinPossession?.ownedSkinNames, []);
    assert.equal(reloaded.value.favorite, 'tara');
    assert.equal(reloaded.value.progression?.balances.Coins, 125);
  } finally {
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage); else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('profile trophy tiers match observed native boundary branches at RVA 0x1113CF4', () => {
  for (const [score, tier] of [[0, 0], [249, 0], [250, 1], [499, 1], [500, 2], [749, 2], [750, 3], [999, 3], [1000, 4], [1999, 4], [2000, 5], [3000, 6], [4000, 6], [5000, 6]]) assert.equal(profileTrophyTier(score), tier);
});

test('profile scroll viewport matches the guarded native wrapper and retains the content origin', () => {
  const scroll = profileScrollGeometry([1, 0, 0, 1, -110, -280],
    { left: -64, top: -2, right: 660, bottom: 574 },
    [1, 0, 0, 1, 200, -283.85]);
  assert.deepEqual({ left: scroll.left, top: scroll.top, width: scroll.width, height: scroll.height, contentX: scroll.contentX },
    { left: -174, top: -282, width: 724, height: 576, contentX: 374 });
  assert.ok(Math.abs(scroll.contentY + 1.85) < 1e-9);
  
  
  
  assert.equal((512 + scroll.left) * 1.5625, 528.125);
  assert.equal((scroll.left + scroll.contentX) * 1.5625, 200 * 1.5625);
});
