export const LOCAL_SOCIAL_POLICY = {
  storageKey: 'brawlstars.dev.local-social.v1',
  fixtureVersion: 2,
  chatLimit: 40,
} as const;

export interface LocalSocialPlayer {
  id: string;
  name: string;
  tag: string;
  trophies: number;
  brawler: string;
  status: 'online' | 'away' | 'offline';
  lastSeen: string;
  friend: boolean;
  invited: boolean;
  request?: 'declined';
}
export interface LocalSocialClub {
  id: string;
  name: string;
  tag: string;
  trophies: number;
  members: number;
  capacity: number;
  type: 'Open' | 'Invite only' | 'Request required' | 'Closed';
  region: string;
  description: string;
  minimumTrophies?: number;
  family?: boolean;
  badge?: string;
  ownerId?: string;
  membersList: Array<{ id: string; name: string; role: 'President' | 'Vice president' | 'Senior' | 'Member'; trophies: number; status: 'online' | 'away' | 'offline' }>;
}
export interface LocalClubChatMessage { id: string; author: string; body: string; time: string; local: boolean }
interface SocialState { version: 2; players: LocalSocialPlayer[]; joinedClub: string | null; invitedClubIds: string[]; chat: Record<string, LocalClubChatMessage[]>; clubs: LocalSocialClub[] }
export interface CreateLocalClubInput { name: string; description: string; type: LocalSocialClub['type']; region: string; minimumTrophies: number; family: boolean; badge: string }

const PLAYER_FIXTURES: LocalSocialPlayer[] = [
  { id: 'piper-0142', name: 'PiperPilot', tag: '#8Q2L0P', trophies: 28431, brawler: 'Piper', status: 'online', lastSeen: 'Playing Gem Grab', friend: true, invited: false },
  { id: 'nita-0721', name: 'BearHug', tag: '#2CJ8YV', trophies: 19854, brawler: 'Nita', status: 'online', lastSeen: 'In the lobby', friend: true, invited: false },
  { id: 'rico-0904', name: 'RicochetRex', tag: '#9L0V8G', trophies: 32105, brawler: 'Rico', status: 'away', lastSeen: 'Away', friend: true, invited: false },
  { id: 'max-1188', name: 'TurboMax', tag: '#V8C2QJ', trophies: 16720, brawler: 'Max', status: 'online', lastSeen: 'Playing Brawl Ball', friend: false, invited: false },
  { id: 'sprout-2031', name: 'LittleSprout', tag: '#P2Y9R0', trophies: 12440, brawler: 'Sprout', status: 'offline', lastSeen: 'Last seen 2 h ago', friend: true, invited: false },
  { id: 'bea-3310', name: 'BeeCool', tag: '#8GJQ2L', trophies: 24602, brawler: 'Bea', status: 'offline', lastSeen: 'Last seen yesterday', friend: true, invited: false },
  { id: 'stu-4407', name: 'StuntDouble', tag: '#Q0V2L8', trophies: 21238, brawler: 'Stu', status: 'offline', lastSeen: 'Last seen 3 d ago', friend: false, invited: false },
];

export const LOCAL_CLUB_FIXTURES: readonly LocalSocialClub[] = [
  { id: 'star-patrol', name: 'Star Patrol', tag: '#2P0QJ8', trophies: 182340, members: 27, capacity: 30, type: 'Open', region: 'International', description: 'Friendly games, good vibes, and a little stardust.', membersList: [
    { id: 'star-1', name: 'NovaNoodle', role: 'President', trophies: 28450, status: 'online' }, { id: 'star-2', name: 'PixelPoco', role: 'Vice president', trophies: 22110, status: 'online' }, { id: 'star-3', name: 'CometCarl', role: 'Senior', trophies: 19820, status: 'away' }, { id: 'star-4', name: 'LunarLou', role: 'Member', trophies: 17440, status: 'offline' }, { id: 'star-5', name: 'MochiMandy', role: 'Member', trophies: 15190, status: 'online' },
  ] },
  { id: 'gem-garden', name: 'Gem Garden', tag: '#8VQ2RC', trophies: 94620, members: 18, capacity: 30, type: 'Request required', region: 'Europe', description: 'Grow together. All experience levels welcome.', membersList: [
    { id: 'gem-1', name: 'Gardenia', role: 'President', trophies: 17240, status: 'online' }, { id: 'gem-2', name: 'BuddingBrawler', role: 'Vice president', trophies: 14600, status: 'away' }, { id: 'gem-3', name: 'MintyMoss', role: 'Senior', trophies: 11290, status: 'offline' }, { id: 'gem-4', name: 'PetalPower', role: 'Member', trophies: 9040, status: 'online' },
  ] },
  { id: 'midnight-mayhem', name: 'Midnight Mayhem', tag: '#J9L0YU', trophies: 256800, members: 30, capacity: 30, type: 'Invite only', region: 'North America', description: 'A full club of night owls and friendly rivals.', membersList: [
    { id: 'mid-1', name: 'Moonshot', role: 'President', trophies: 32800, status: 'offline' }, { id: 'mid-2', name: 'NightOwlNita', role: 'Vice president', trophies: 27650, status: 'online' }, { id: 'mid-3', name: 'ShadowSprout', role: 'Senior', trophies: 24810, status: 'away' },
  ] },
  { id: 'tiny-titans', name: 'Tiny Titans', tag: '#0Q2W8E', trophies: 53710, members: 12, capacity: 30, type: 'Open', region: 'International', description: 'Small team, big plays. Come say hi!', membersList: [
    { id: 'tiny-1', name: 'PocketPower', role: 'President', trophies: 13490, status: 'online' }, { id: 'tiny-2', name: 'MiniMeteor', role: 'Senior', trophies: 8840, status: 'offline' }, { id: 'tiny-3', name: 'TinyTara', role: 'Member', trophies: 7210, status: 'online' },
  ] },
];

function freshState(): SocialState {
  return { version: 2, players: structuredClone(PLAYER_FIXTURES), joinedClub: null, invitedClubIds: [], clubs: [], chat: {
    'star-patrol': [{ id: 'welcome-1', author: 'NovaNoodle', body: 'Welcome to Star Patrol! Drop by and say hi 👋', time: '09:42', local: false }, { id: 'welcome-2', author: 'PixelPoco', body: 'Friendly games later if anyone is around!', time: '09:48', local: false }],
    'gem-garden': [{ id: 'welcome-3', author: 'Gardenia', body: 'Welcome to the garden 🌱', time: '08:15', local: false }],
    'midnight-mayhem': [{ id: 'welcome-4', author: 'Moonshot', body: 'See you in the arena tonight.', time: '22:10', local: false }],
    'tiny-titans': [{ id: 'welcome-5', author: 'PocketPower', body: 'Glad you found us!', time: '12:02', local: false }],
  } };
}

function readState(): SocialState {
  const fallback = freshState();
  try {
    const raw = localStorage.getItem(LOCAL_SOCIAL_POLICY.storageKey);
    if (!raw) return fallback;
    const value = JSON.parse(raw) as Omit<Partial<SocialState>, 'version'> & { version?: unknown };
    const version = value.version;
    if (version !== 1 && version !== 2) return fallback;
    const players = Array.isArray(value.players) ? value.players.filter(isLocalPlayer) : fallback.players;
    const clubs = version === 2 && Array.isArray(value.clubs) ? value.clubs.filter(isLocalClub) : [];
    const chat = value.chat && typeof value.chat === 'object' ? Object.fromEntries(Object.entries(value.chat).filter(([id, rows]) => /^[a-z0-9-]{1,96}$/i.test(id) && Array.isArray(rows)).map(([id, rows]) => [id, (rows as LocalClubChatMessage[]).filter(isChatMessage).slice(-LOCAL_SOCIAL_POLICY.chatLimit)])) : fallback.chat;
    const ids = new Set([...LOCAL_CLUB_FIXTURES, ...clubs].map(club => club.id));
    const joinedClub = typeof value.joinedClub === 'string' && ids.has(value.joinedClub) ? value.joinedClub : null;
    const invitedClubIds = Array.isArray(value.invitedClubIds) ? [...new Set(value.invitedClubIds.filter((id): id is string => typeof id === 'string' && ids.has(id)))] : [];
    const migrated: SocialState = { version: 2, players, joinedClub, invitedClubIds, chat: { ...fallback.chat, ...chat }, clubs };
    if (version === 1) { try { localStorage.setItem(LOCAL_SOCIAL_POLICY.storageKey, JSON.stringify(migrated)); } catch {  } }
    return migrated;
  } catch { return fallback; }
}

function isLocalPlayer(value: unknown): value is LocalSocialPlayer {
  const player = value as Partial<LocalSocialPlayer> | null;
  return !!player && typeof player.id === 'string' && typeof player.name === 'string' && typeof player.tag === 'string'
    && Number.isSafeInteger(player.trophies) && Number(player.trophies) >= 0 && typeof player.brawler === 'string'
    && ['online', 'away', 'offline'].includes(player.status as string) && typeof player.lastSeen === 'string'
    && typeof player.friend === 'boolean' && typeof player.invited === 'boolean'
    && (player.request === undefined || player.request === 'declined');
}

function isChatMessage(row: unknown): row is LocalClubChatMessage {
  const item = row as Partial<LocalClubChatMessage> | null;
  return !!item && typeof item.id === 'string' && typeof item.body === 'string' && typeof item.author === 'string' && typeof item.time === 'string' && typeof item.local === 'boolean';
}
function isLocalClub(value: unknown): value is LocalSocialClub {
  const club = value as Partial<LocalSocialClub> | null;
  return !!club && typeof club.id === 'string' && /^local-club-[a-z0-9-]{1,85}$/i.test(club.id)
    && typeof club.name === 'string' && typeof club.tag === 'string'
    && Number.isSafeInteger(club.trophies) && Number(club.trophies) >= 0
    && Number.isSafeInteger(club.members) && Number(club.members) >= 0
    && Number.isSafeInteger(club.capacity) && Number(club.capacity) > 0 && Number(club.members) <= Number(club.capacity)
    && ['Open', 'Invite only', 'Request required', 'Closed'].includes(club.type as string)
    && typeof club.region === 'string' && typeof club.description === 'string'
    && Array.isArray(club.membersList) && club.membersList.length <= Number(club.members) && club.membersList.every(member => !!member
      && typeof member.id === 'string' && typeof member.name === 'string'
      && ['President', 'Vice president', 'Senior', 'Member'].includes(member.role)
      && Number.isSafeInteger(member.trophies) && member.trophies >= 0
      && ['online', 'away', 'offline'].includes(member.status))
    && (club.ownerId === undefined || typeof club.ownerId === 'string'
      && club.membersList.some(member => member.id === club.ownerId && member.role === 'President'));
}

function localPlayer() {
  try {
    const profile = JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1') ?? 'null') as { name?: unknown; trophies?: unknown } | null;
    const name = typeof profile?.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 16) : 'Player';
    const trophies = profile?.trophies && typeof profile.trophies === 'object' ? Object.values(profile.trophies as Record<string, unknown>).reduce<number>((sum, n) => sum + (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0), 0) : 0;
    return { id: 'local-player', name, trophies };
  } catch { return { id: 'local-player', name: 'Player', trophies: 0 }; }
}

export class LocalSocialService {
  private state = readState();
  currentPlayer() { return localPlayer(); }
  private commit(next: SocialState) {
    try { localStorage.setItem(LOCAL_SOCIAL_POLICY.storageKey, JSON.stringify(next)); this.state = next; return true; }
    catch { return false; }
  }
  friends() { return this.state.players.filter(player => player.friend); }
  onlineFriends() { return this.state.players.filter(player => player.friend && player.status !== 'offline'); }
  recentPlayers() { return this.state.players.filter(player => !player.friend); }
  friendRequests() { return this.state.players.filter(player => !player.friend && player.request !== 'declined'); }
  declineFriendRequest(id: string) {
    if (!this.friendRequests().some(player => player.id === id)) return false;
    return this.commit({ ...this.state, players: this.state.players.map(player => player.id === id ? { ...player, request: 'declined' as const } : player) });
  }
  findPlayer(query: string) {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return [];
    return this.state.players.filter(player => player.id.toLocaleLowerCase() === normalized || player.tag.toLocaleLowerCase() === normalized || player.name.toLocaleLowerCase().includes(normalized));
  }
  addFriend(id: string) {
    const player = this.state.players.find(item => item.id === id);
    if (!player || player.friend) return false;
    const players = this.state.players.map(item => item.id === id ? { ...item, friend: true, invited: false } : item);
    return this.commit({ ...this.state, players });
  }
  inviteFriend(id: string) {
    const player = this.state.players.find(item => item.id === id && item.friend && item.status !== 'offline');
    if (!player) return false;
    const players = this.state.players.map(item => item.id === id ? { ...item, invited: true } : item);
    return this.commit({ ...this.state, players });
  }
  searchClubs(query = '') {
    const q = query.trim().toLocaleLowerCase();
    return this.clubs().filter(club => !q || club.name.toLocaleLowerCase().includes(q) || club.tag.toLocaleLowerCase() === q || club.region.toLocaleLowerCase().includes(q));
  }
  clubs() { return [...LOCAL_CLUB_FIXTURES, ...this.state.clubs]; }
  club(id: string | null = this.state.joinedClub) { return this.clubs().find(club => club.id === id) ?? null; }
  get joinedClubId() { return this.state.joinedClub; }
  createClub(input: CreateLocalClubInput) {
    const name = input.name.trim(), description = input.description.trim().slice(0, 128);
    if (name.length < 2 || name.length > 15 || !['Open', 'Invite only', 'Request required', 'Closed'].includes(input.type) || !Number.isSafeInteger(input.minimumTrophies) || input.minimumTrophies < 0 || typeof input.family !== 'boolean' || !input.badge.trim() || !input.region.trim() || this.state.joinedClub) return false;
    const owner = localPlayer(), id = `local-club-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const club: LocalSocialClub = { id, name, tag: `#${Math.random().toString(36).slice(2, 8).toUpperCase()}`, trophies: owner.trophies, members: 1, capacity: 30, type: input.type, region: input.region, description, minimumTrophies: input.minimumTrophies, family: input.family, badge: input.badge, ownerId: owner.id, membersList: [{ ...owner, role: 'President', status: 'online' }] };
    return this.commit({ ...this.state, clubs: [...this.state.clubs, club], joinedClub: id, chat: { ...this.state.chat, [id]: [] } });
  }
  joinClub(id: string) {
    const club = this.club(id);
    if (!club || this.state.joinedClub || club.members >= club.capacity || club.type !== 'Open') return false;
    return this.commit({ ...this.state, joinedClub: id });
  }
  leaveClub() {
    const id = this.state.joinedClub;
    if (!id) return false;
    const club = this.state.clubs.find(item => item.id === id);
    const ownsClub = club?.ownerId === 'local-player';
    const clubs = ownsClub ? this.state.clubs.filter(item => item.id !== id) : this.state.clubs;
    const chat = { ...this.state.chat };
    if (ownsClub) delete chat[id];
    return this.commit({ ...this.state, joinedClub: null, clubs, chat, invitedClubIds: this.state.invitedClubIds.filter(invite => invite !== id) });
  }
  requestClubInvite(id: string) {
    const club = this.club(id);
    if (!club || club.type === 'Open' || club.type === 'Closed' || this.state.joinedClub) return false;
    return this.commit({ ...this.state, invitedClubIds: [...new Set([...this.state.invitedClubIds, id])] });
  }
  hasRequestedClubInvite(id: string) { return this.state.invitedClubIds.includes(id); }
  chatMessages(id: string) { return [...(this.state.chat[id] ?? [])]; }
  sendLocalChat(id: string, body: string) {
    if (this.state.joinedClub !== id) return false;
    const clean = body.trim().slice(0, 120);
    if (!clean) return false;
    const rows = [...(this.state.chat[id] ?? [])];
    rows.push({ id: `local-${Date.now()}-${rows.length}`, author: localPlayer().name, body: clean, time: new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date()), local: true });
    return this.commit({ ...this.state, chat: { ...this.state.chat, [id]: rows.slice(-LOCAL_SOCIAL_POLICY.chatLimit) } });
  }
  reset() { return this.commit(freshState()); }
}

export const localSocial = new LocalSocialService();
