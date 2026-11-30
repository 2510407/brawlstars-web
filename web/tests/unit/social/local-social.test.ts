import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalSocialService, LOCAL_CLUB_FIXTURES, LOCAL_SOCIAL_POLICY } from '../../../src/platform/social/local-social';

class StorageFixture {
  private data = new Map<string, string>();
  failWrites = false;
  writeAttempts = 0;
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.writeAttempts++; if (this.failWrites) throw new Error('quota exceeded'); this.data.set(key, String(value)); }
  removeItem(key: string) { this.data.delete(key); }
}

test('accept and reject resolve different incoming requests and failed writes preserve both', () => {
  const storage = new StorageFixture();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const social = new LocalSocialService();
  const [accepted, rejected] = social.friendRequests();
  storage.failWrites = true;
  assert.equal(social.declineFriendRequest(rejected.id), false);
  assert.equal(social.addFriend(accepted.id), false);
  assert.equal(social.friendRequests().length, 2);
  storage.failWrites = false;
  assert.equal(social.declineFriendRequest(rejected.id), true);
  assert.equal(social.addFriend(accepted.id), true);
  const restored = new LocalSocialService();
  assert.equal(restored.friendRequests().length, 0);
  assert.ok(restored.friends().some(row => row.id === accepted.id));
  assert.ok(!restored.friends().some(row => row.id === rejected.id));
  assert.equal(restored.declineFriendRequest(rejected.id), false);
});

test('fictional social fixtures are stable and persist local friend, invitation, club, and chat actions', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new StorageFixture() });
  const social = new LocalSocialService();
  assert.equal(social.friends().length, 5);
  assert.deepEqual(social.onlineFriends().map(player => player.id), ['piper-0142', 'nita-0721', 'rico-0904']);
  assert.equal(social.searchClubs('garden')[0]?.id, 'gem-garden');
  assert.equal(social.searchClubs('#8VQ2RC')[0]?.name, 'Gem Garden');
  assert.equal(social.addFriend('max-1188'), true);
  assert.equal(social.friends().some(player => player.id === 'max-1188'), true);
  assert.equal(social.inviteFriend('max-1188'), true);
  assert.equal(social.joinClub('star-patrol'), true);
  assert.equal(social.sendLocalChat('star-patrol', 'Ready for a friendly match?'), true);
  assert.equal(social.sendLocalChat('gem-garden', 'not a member'), false);
  assert.equal(social.leaveClub(), true);

  const reloaded = new LocalSocialService();
  assert.equal(reloaded.friends().some(player => player.id === 'max-1188'), true);
  assert.equal(reloaded.onlineFriends().find(player => player.id === 'max-1188')?.invited, true);
  assert.equal(reloaded.joinedClubId, null);
  assert.equal(reloaded.chatMessages('star-patrol').at(-1)?.body, 'Ready for a friendly match?');
  assert.equal(LOCAL_CLUB_FIXTURES.every(club => club.membersList.length > 0), true);
  assert.equal(LOCAL_SOCIAL_POLICY.storageKey, 'brawlstars.dev.local-social.v1');
});

test('club membership rules and request actions remain local and deterministic', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new StorageFixture() });
  const social = new LocalSocialService();
  assert.equal(social.requestClubInvite('gem-garden'), true);
  assert.equal(social.hasRequestedClubInvite('gem-garden'), true);
  assert.equal(social.joinClub('midnight-mayhem'), false);
  assert.equal(social.joinClub('gem-garden'), false);
  assert.equal(social.joinClub('tiny-titans'), true);
  assert.equal(social.requestClubInvite('gem-garden'), false);
});

test('created clubs retain form settings, owner identity, chat and membership across reload', () => {
  const storage = new StorageFixture();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  storage.setItem('brawlstars.dev.profile.v1', JSON.stringify({ version: 1, name: 'Ritmada', trophies: { shelly: 1200, colt: 800 } }));
  let social = new LocalSocialService();
  assert.equal(social.createClub({ name: 'Ritmada', description: 'Local club', type: 'Request required', region: 'US', minimumTrophies: 600, family: false, badge: 'badge_7' }), true);
  const id = social.joinedClubId!;
  let club = social.searchClubs('Ritmada')[0];
  assert.equal(club.id, id);
  assert.deepEqual([club.description, club.type, club.region, club.minimumTrophies, club.family, club.badge, club.members], ['Local club', 'Request required', 'US', 600, false, 'badge_7', 1]);
  assert.deepEqual(club.membersList[0], { id: 'local-player', name: 'Ritmada', trophies: 2000, role: 'President', status: 'online' });
  assert.equal(social.sendLocalChat(id, 'hello'), true);
  social = new LocalSocialService();
  club = social.club(id)!;
  assert.equal(club.name, 'Ritmada');
  assert.equal(social.chatMessages(id).at(-1)?.author, 'Ritmada');
  assert.equal(social.chatMessages(id).at(-1)?.body, 'hello');
  assert.equal(social.leaveClub(), true);
  assert.equal(new LocalSocialService().searchClubs('Ritmada').length, 0);
});

test('v1 migration preserves friends and complete chat threads and failed writes do not mutate state', () => {
  const storage = new StorageFixture();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const old = { version: 1, players: [{ id: 'saved-player', name: 'Saved', tag: '#ABC123', trophies: 12, brawler: 'Nita', status: 'online', lastSeen: 'Lobby', friend: true, invited: false }], joinedClub: null, invitedClubIds: [], chat: { 'old-club': [{ id: 'old-msg', author: 'Friend', body: 'keep me', time: '09:00', local: false }] } };
  storage.setItem(LOCAL_SOCIAL_POLICY.storageKey, JSON.stringify(old));
  const social = new LocalSocialService();
  assert.equal(social.friends()[0]?.name, 'Saved');
  assert.equal(social.chatMessages('old-club')[0]?.body, 'keep me');
  assert.equal(JSON.parse(storage.getItem(LOCAL_SOCIAL_POLICY.storageKey)!).version, 2);
  storage.failWrites = true;
  const writesBefore = storage.writeAttempts;
  assert.equal(social.createClub({ name: 'Unsaved', description: '', type: 'Open', region: 'US', minimumTrophies: 0, family: true, badge: 'badge_1' }), false);
  assert.equal(storage.writeAttempts, writesBefore + 1, 'a valid empty-description club must reach the failing write');
  assert.equal(social.searchClubs('Unsaved').length, 0);
  assert.equal(social.joinClub('star-patrol'), false);
  assert.equal(social.joinedClubId, null);
  storage.failWrites = false;
  assert.equal(social.joinClub('star-patrol'), true);
  storage.failWrites = true;
  const previousMessages = social.chatMessages('star-patrol');
  assert.equal(social.sendLocalChat('star-patrol', 'not persisted'), false);
  assert.deepEqual(social.chatMessages('star-patrol'), previousMessages);
  assert.equal(social.leaveClub(), false);
  assert.equal(social.joinedClubId, 'star-patrol');
});

test('blank descriptions and closed creation settings roundtrip without opening admission', () => {
  const storage = new StorageFixture();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  let social = new LocalSocialService();
  assert.equal(social.createClub({ name: 'Quiet Club', description: '', type: 'Closed', region: 'US', minimumTrophies: 0, family: true, badge: 'badge_1' }), true);
  const id = social.joinedClubId!;
  social = new LocalSocialService();
  assert.equal(social.club(id)?.description, '');
  assert.equal(social.club(id)?.type, 'Closed');
  assert.equal(social.requestClubInvite(id), false);
  assert.equal(social.club(id)?.membersList[0].role, 'President');
});

test('malformed saved club members cannot leave an unresolved membership blocking local actions', () => {
  const storage = new StorageFixture();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const social = new LocalSocialService();
  assert.equal(social.createClub({ name: 'Repairable', description: '', type: 'Open', region: 'US', minimumTrophies: 0, family: true, badge: 'badge_1' }), true);
  const saved = JSON.parse(storage.getItem(LOCAL_SOCIAL_POLICY.storageKey)!);
  saved.clubs[0].membersList = [null];
  storage.setItem(LOCAL_SOCIAL_POLICY.storageKey, JSON.stringify(saved));
  const restored = new LocalSocialService();
  assert.equal(restored.joinedClubId, null);
  assert.equal(restored.searchClubs('Repairable').length, 0);
  assert.equal(restored.joinClub('star-patrol'), true);
  saved.clubs[0].membersList = [];
  storage.setItem(LOCAL_SOCIAL_POLICY.storageKey, JSON.stringify(saved));
  assert.equal(new LocalSocialService().joinedClubId, null, 'a named owner must have a President member row');
});

test('club names are display labels while membership uses distinct stable identifiers', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new StorageFixture() });
  const social = new LocalSocialService();
  assert.equal(social.createClub({ name: 'Star Patrol', description: '', type: 'Open', region: 'FR', minimumTrophies: 0, family: true, badge: 'badge_1' }), true);
  const matching = social.searchClubs('Star Patrol');
  assert.equal(matching.length, 2);
  assert.notEqual(matching[0].id, matching[1].id);
  assert.notEqual(social.joinedClubId, 'star-patrol');
  assert.equal(social.leaveClub(), true);
  assert.equal(social.club('star-patrol')?.name, 'Star Patrol', 'leaving the created club must preserve its same-named fixture');
});

test('malformed saved players cannot become friends or incoming requests', () => {
  const storage = new StorageFixture();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const valid = { id: 'saved', name: 'Saved', tag: '#ABC', trophies: 12, brawler: 'Nita', status: 'online', lastSeen: 'Lobby', friend: true, invited: false };
  const invalid = [{ trophies: -1 }, { trophies: 1.5 }, { trophies: 1e100 }, { friend: 'false' }, { invited: null }, { lastSeen: 0 }, { request: 'accepted' }];
  storage.setItem(LOCAL_SOCIAL_POLICY.storageKey, JSON.stringify({ version: 2, players: [valid, ...invalid.map(fields => ({ ...valid, ...fields }))] }));
  const social = new LocalSocialService();
  assert.deepEqual(social.friends(), [valid]);
  assert.equal(social.friendRequests().length, 0);
});
