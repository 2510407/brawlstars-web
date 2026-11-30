import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { LeaderboardAcquisition } from '../../../src/ui/social/leaderboard-acquisition';
import { changeLeaderboardGroup, changeLeaderboardTab, validateLeaderboardSelection, validateLeaderboardSnapshot, type LeaderboardRequest, type LeaderboardResult, type LeaderboardSelection, type LeaderboardSnapshot } from '../../../src/ui/social/leaderboard-model';

const request: LeaderboardRequest = { group: 'prestige', listType: 1, hero: null, scope: 'region', region: 7, country: 'Fixture Country' };
function snapshot(forRequest = request): LeaderboardSnapshot {
  return { request: forRequest, rows: [{ kind: 'player', key: 'fixture-a', ordinal: 0, self: false, score: 123, totalPrestige: 0, player: { name: 'Fixture A', icon: null } }], personal: null };
}

test('all ten canonical group transitions match original ARM64 execution', () => {
  const oracle = JSON.parse(readFileSync(new URL('../../../../research/native/leaderboards-navigation-oracle/native-results.json', import.meta.url), 'utf8'));
  assert.equal(oracle.status, 'passed');
  const cases = oracle.cases.filter((entry: { canonical: boolean }) => entry.canonical);
  assert.equal(cases.length, 10);
  for (const entry of cases) {
    const before: LeaderboardSelection = { group: entry.from.group, listType: entry.from.type, hero: entry.from.type === 0 || entry.from.type === 5 ? 'OpaqueFixtureHero' : null };
    const after = changeLeaderboardGroup(before, entry.toHeaderGroup === 0 ? 'prestige' : 'legacy');
    assert.equal(after.listType, entry.resultMode);
    assert.equal(after.hero === null ? '0x0' : entry.heroPointerBefore, entry.heroPointerAfter);
    assert.deepEqual(entry.buttonActiveA_B, entry.toHeaderGroup === 0 ? [1, 0] : [0, 1]);
  }
});

test('native header group transitions retain hero filters and convert clubs to legacy total', () => {
  const cases: [LeaderboardSelection, 'prestige' | 'legacy', LeaderboardSelection][] = [
    [{ group: 'prestige', listType: 0, hero: 'FixtureHero' }, 'legacy', { group: 'legacy', listType: 5, hero: 'FixtureHero' }],
    [{ group: 'prestige', listType: 1, hero: null }, 'legacy', { group: 'legacy', listType: 6, hero: null }],
    [{ group: 'prestige', listType: 2, hero: null }, 'legacy', { group: 'legacy', listType: 6, hero: null }],
    [{ group: 'legacy', listType: 5, hero: 'FixtureHero' }, 'prestige', { group: 'prestige', listType: 0, hero: 'FixtureHero' }],
    [{ group: 'legacy', listType: 6, hero: null }, 'prestige', { group: 'prestige', listType: 1, hero: null }],
  ];
  for (const [before, group, after] of cases) {
    const original = JSON.stringify(before);
    assert.deepEqual(changeLeaderboardGroup(before, group), after);
    assert.equal(JSON.stringify(before), original);
  }
  assert.throws(() => changeLeaderboardTab(cases[0][2], 'clubs'), /no legacy tab/);
  assert.throws(() => changeLeaderboardTab(request, 'heroes'), /hero filter/);
  assert.deepEqual(changeLeaderboardTab(request, 'heroes', 'FixtureHero'), cases[0][0]);
  assert.throws(() => validateLeaderboardSelection({ group: 'legacy', listType: 2, hero: null }), /group\/type/);
});

test('snapshot validation freezes a complete copy and rejects cross-selection or partial data', () => {
  const source = snapshot(), checked = validateLeaderboardSnapshot(source, request);
  assert.deepEqual(checked, source);
  assert.notEqual(checked.rows, source.rows);
  assert.ok(Object.isFrozen(checked) && Object.isFrozen(checked.rows) && Object.isFrozen(checked.rows[0]));
  const badValues = [
    { ...source, request: { ...request, scope: 'country' } },
    { ...source, rows: [source.rows[0], source.rows[0]] },
    { ...source, rows: [{ ...source.rows[0], score: NaN }] },
    { ...source, rows: [{ ...source.rows[0], totalPrestige: undefined }] },
    { ...source, personal: undefined },
    { ...source, rows: [{ kind: 'club', key: 'fixture-club', ordinal: 0, self: false, score: 1, club: null }] },
  ];
  for (const bad of badValues) assert.throws(() => validateLeaderboardSnapshot(bad as LeaderboardSnapshot, request), /Leaderboard data/);
  assert.equal(JSON.stringify(source), JSON.stringify(snapshot()));
});

test('native club and missing-player consumer branches accept explicit complete provider fields', () => {
  const clubRequest: LeaderboardRequest = { ...request, listType: 2 };
  const club: LeaderboardSnapshot = { request: clubRequest, rows: [{ kind: 'club', key: 'fixture-club', ordinal: -1, self: false, score: 5, club: { name: 'Fixture Club', icon: null, members: 12 } }], personal: null };
  assert.equal(validateLeaderboardSnapshot(club, clubRequest).rows[0].kind, 'club');
  const missing: LeaderboardSnapshot = { ...snapshot(), rows: [{ kind: 'player', key: 'missing', ordinal: -1, self: false, score: 0, totalPrestige: 0, player: null }] };
  assert.equal(validateLeaderboardSnapshot(missing, request).rows[0].ordinal, -1);
});

test('acquisition aborts replaced requests and discards late responses even when a provider ignores cancellation', async () => {
  const pending: { resolve: (value: LeaderboardResult) => void; signal: AbortSignal }[] = [];
  const events: string[] = [];
  const acquisition = new LeaderboardAcquisition((_request, signal) => new Promise(resolve => pending.push({ resolve, signal })), state => events.push(state.kind));
  const first = acquisition.load(request), next = { ...request, scope: 'country' as const };
  const second = acquisition.load(next);
  assert.equal(pending[0].signal.aborted, true);
  pending[1].resolve({ kind: 'ready', snapshot: snapshot(next) }); await second;
  pending[0].resolve({ kind: 'ready', snapshot: snapshot() }); await first;
  assert.equal(acquisition.state.kind, 'ready');
  assert.deepEqual(acquisition.state.request, next);
  assert.deepEqual(events, ['loading', 'loading', 'ready']);
  const third = acquisition.load(request), before = events.length;
  acquisition.dispose(); pending[2].resolve({ kind: 'ready', snapshot: snapshot() }); await third;
  assert.equal(events.length, before);
});

test('unavailable, invalid snapshots and provider failure stay distinct without publishing partial rows', async () => {
  const absent = new LeaderboardAcquisition(undefined, () => {});
  await absent.load(request); assert.equal(absent.state.kind, 'unavailable');
  const broken = new LeaderboardAcquisition(async () => ({ kind: 'ready', snapshot: { ...snapshot(), personal: undefined } as unknown as LeaderboardSnapshot }), () => {});
  await broken.load(request); assert.equal(broken.state.kind, 'failed');
  const providerError = new Error('fixture failure');
  const failure = new LeaderboardAcquisition(async () => { throw providerError; }, () => {});
  await failure.load(request); assert.equal(failure.state.kind, 'failed');
  if (failure.state.kind === 'failed') {
    assert.notEqual(failure.state.error, providerError);
    assert.ok(Object.isFrozen(failure.state.error));
    providerError.message = 'changed after publication';
    assert.equal(failure.state.error.message, 'fixture failure');
  }
  failure.cancel(); assert.deepEqual(failure.state, { kind: 'unavailable', request: null });
});
