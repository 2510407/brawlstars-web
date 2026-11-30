import assert from 'node:assert/strict';
import test from 'node:test';
import { LOCAL_CLUB_FIXTURES } from '../../../src/platform/social/local-social';
import { localClubMemberRows } from '../../../src/platform/social/local-club-members';

test('fictional member rows agree with all four club counts and trophy totals without changing fixtures', () => {
  const before = JSON.stringify(LOCAL_CLUB_FIXTURES);
  for (const club of LOCAL_CLUB_FIXTURES) {
    const rows = localClubMemberRows(club);
    assert.equal(rows.length, club.members);
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
    assert.equal(rows.reduce((sum, row) => sum + row.trophies, 0), club.trophies);
    assert.deepEqual(rows.slice(0, club.membersList.length), club.membersList);
  }
  assert.equal(JSON.stringify(LOCAL_CLUB_FIXTURES), before);
});

test('membership projection includes the current player once and preserves an owner role', () => {
  const fixture = LOCAL_CLUB_FIXTURES[0];
  const joined = localClubMemberRows(fixture, { name: 'Player', trophies: 50 });
  assert.equal(joined.length, fixture.members + 1);
  assert.equal(joined.at(-1)?.role, 'Member');
  const owned = { ...fixture, members: 1, trophies: 50, membersList: [{ id: 'local-player', name: 'Old name', trophies: 50, role: 'President' as const, status: 'online' as const }] };
  const current = localClubMemberRows(owned, { name: 'New name', trophies: 60 });
  assert.equal(current.length, 1);
  assert.deepEqual(current[0], { id: 'local-player', name: 'New name', trophies: 60, role: 'President', status: 'online' });
  assert.equal(owned.membersList[0].name, 'Old name');
});
