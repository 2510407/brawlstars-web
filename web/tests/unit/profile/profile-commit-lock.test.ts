import assert from 'node:assert/strict';
import test from 'node:test';
import { withProfileCommitLock } from '../../../src/platform/profile/profile-commit-lock';
import { ProfileStore, type Profile } from '../../../src/platform/profile/profile';

function replaceGlobal(name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  return () => descriptor ? Object.defineProperty(globalThis, name, descriptor) : Reflect.deleteProperty(globalThis, name);
}

test('without Web Locks or IndexedDB, the callback is not run', async () => {
  const restoreNavigator = replaceGlobal('navigator', {});
  const restoreIndexedDB = replaceGlobal('indexedDB', undefined);
  let called = false;
  try {
    await assert.rejects(withProfileCommitLock('profile-test', () => { called = true; }), /Web Locks or IndexedDB/);
    assert.equal(called, false);
  } finally {
    restoreIndexedDB(); restoreNavigator();
  }
});

test('a callback error propagates and the real Node Web Lock is available again', { skip: !globalThis.navigator?.locks }, async () => {
  const lockName = `profile-commit-lock-test-${process.pid}`;
  const expected = new Error('intentional callback failure');
  await assert.rejects(withProfileCommitLock(lockName, () => { throw expected; }), error => error === expected);
  let called = false;
  await withProfileCommitLock(lockName, () => { called = true; });
  assert.equal(called, true);
});

test('ProfileStore serializes commits and rejects a second instance with a stale snapshot', async () => {
  const values = new Map<string, string>();
  const restoreStorage = replaceGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
  });
  try {
    const profile: Profile = {
      version: 1, name: 'Player', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal',
      trophies: { shelly: 15 }, wins: 0, played: 0, sound: true, music: true, volume: 0.35,
      history: [], favorite: 'shelly', collectionPreferences: { questsEnabled: false, favoritesEnabled: false, favoriteBrawlerIds: [] }, statistics: { highestTrophies: 15, wins3v3: 0, winsShowdown: 0 },
    };
    const key = 'brawlstars.dev.profile.v1';
    values.set(key, JSON.stringify(profile));
    const first = new ProfileStore(), second = new ProfileStore();
    const milestones = [
      { TrophyCount: '0', RewardType: '', RewardCount: '', RewardExtraData: '', RewardData: '' },
      { TrophyCount: '10', RewardType: 'Coins', RewardCount: '5', RewardExtraData: '', RewardData: '' },
    ] as never[];
    const results = await Promise.allSettled([
      first.claimTrophyReward(milestones, 1),
      second.claimTrophyReward(milestones, 1),
    ]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter(result => result.status === 'rejected').length, 1);
    const saved = JSON.parse(values.get(key)!);
    assert.deepEqual(saved.progression.claimed, [1]);
    assert.equal(saved.progression.balances.Coins, 5);
  } finally {
    restoreStorage();
  }
});
