import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalLeaderboardProvider, LOCAL_LEADERBOARD_CONTEXT, readLocalLeaderboardProfile } from '../../../src/platform/social/local-leaderboard';
import { validateLeaderboardSnapshot, type LeaderboardRequest } from '../../../src/ui/social/leaderboard-model';

const request = (patch: Partial<LeaderboardRequest> = {}): LeaderboardRequest => ({
  group: 'prestige', listType: 1, hero: null, ...LOCAL_LEADERBOARD_CONTEXT, ...patch,
});

test('local provider returns stable fictional global totals and a profile-backed personal row', async () => {
  const provider = createLocalLeaderboardProvider(() => ({ name: 'Local Pilot', selected: 'shelly', trophies: { shelly: 540, colt: 315 }, statistics: { highestTrophies: 940 } }));
  const input = request(), first = await provider(input, new AbortController().signal), second = await provider(input, new AbortController().signal);
  assert.equal(first.kind, 'ready'); assert.equal(second.kind, 'ready');
  if (first.kind !== 'ready' || second.kind !== 'ready') return;
  assert.deepEqual(first.snapshot, second.snapshot);
  const snapshot = validateLeaderboardSnapshot(first.snapshot, input);
  assert.equal(snapshot.rows.length, 72);
  assert.ok(snapshot.rows.every(row => row.kind === 'player' && row.player?.name && row.score > 0));
  assert.ok(snapshot.rows.every(row => row.kind === 'player' && row.player?.icon === 'player_icon_00'), 'local players use the base game icon');
  assert.equal(snapshot.personal?.kind, 'player');
  if (snapshot.personal?.kind === 'player') {
    assert.equal(snapshot.personal.player?.name, 'Local Pilot');
    assert.equal(snapshot.personal.score, 855);
    assert.equal(snapshot.personal.self, true);
    assert.equal(snapshot.personal.ordinal, snapshot.rows.filter(row => row.score > 855).length);
  }
});

test('global, country, total, legacy, hero and club requests produce matching row shapes', async () => {
  const provider = createLocalLeaderboardProvider(() => ({ name: 'Pilot', selected: 'shelly', trophies: { shelly: 540, colt: 315 }, statistics: { highestTrophies: 940 } }));
  const cases = [
    request(), request({ scope: 'country', country: 'Canada' }),
    request({ listType: 0, hero: 'Shelly' }), request({ group: 'legacy', listType: 6 }),
    request({ group: 'legacy', listType: 5, hero: 'Shelly' }), request({ listType: 2 }),
  ];
  const snapshots = [];
  for (const input of cases) {
    const result = await provider(input, new AbortController().signal);
    assert.equal(result.kind, 'ready');
    if (result.kind === 'ready') snapshots.push(validateLeaderboardSnapshot(result.snapshot, input));
  }
  assert.notDeepEqual(snapshots[0].rows, snapshots[1].rows, 'country seed changes its fictional table');
  assert.equal(snapshots[2].personal?.kind, 'player');
  assert.equal(snapshots[2].personal?.score, 540);
  assert.equal(snapshots[3].personal?.kind, 'player');
  assert.equal(snapshots[3].personal?.score, 940);
  assert.ok(snapshots[3].rows.every(row => row.kind === 'player' && row.totalPrestige === 0));
  assert.equal(snapshots[5].personal, null);
  assert.ok(snapshots[5].rows.every(row => row.kind === 'club' && row.club && row.club.members <= 30));
});

test('local profile adapter accepts only the existing versioned profile record and tolerates storage failures', () => {
  const storage = { getItem: (key: string) => key === 'brawlstars.dev.profile.v1' ? JSON.stringify({ version: 1, name: 'Saved Player', selected: 'shelly', trophies: { shelly: 27 } }) : null };
  assert.deepEqual(readLocalLeaderboardProfile(storage), { version: 1, name: 'Saved Player', selected: 'shelly', trophies: { shelly: 27 } });
  assert.deepEqual(readLocalLeaderboardProfile({ getItem: () => '{bad json' }), {});
  assert.deepEqual(readLocalLeaderboardProfile({ getItem: () => JSON.stringify({ version: 9, name: 'other' }) }), {});
});

test('a malformed stored selection keeps the personal leaderboard row available', async () => {
  const input = request({ listType: 0, hero: 'Shelly' });
  const storage = { getItem: () => JSON.stringify({ version: 1, selected: 42 }) };
  const provider = createLocalLeaderboardProvider(() => readLocalLeaderboardProfile(storage));
  const result = await provider(input, new AbortController().signal);
  assert.equal(result.kind, 'ready');
  assert.equal(result.snapshot.personal?.score, 0);
});

