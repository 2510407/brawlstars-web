import type { LocalSocialClub } from './local-social';

export type LocalClubMember = LocalSocialClub['membersList'][number];
const NAMES = ['NovaFox', 'PixelLynx', 'CometBee', 'MintRaven', 'OrbitPanda', 'LunarOtter',
  'MangoWolf', 'EchoFinch', 'TurboMoth', 'JellyShark', 'SunnyGecko', 'FrostRobin',
  'StarBadger', 'CosmoDuck', 'AquaKoala', 'SparkMole', 'NeonFalcon', 'CloudTiger',
  'RocketWren', 'BerryHawk', 'MoonFerret', 'GoldenKiwi', 'RubySeal', 'CoralYak',
  'SilverStoat', 'AmberIbis', 'MarbleSwan', 'VelvetCrab', 'CobaltFrog', 'OpalDove'];

export function localClubMemberRows(club: LocalSocialClub, player?: { name: string; trophies: number }): LocalClubMember[] {
  const rows = club.membersList.map(member => ({ ...member }));
  const missing = Math.max(0, club.members - rows.length);
  const remaining = Math.max(0, club.trophies - rows.reduce((sum, member) => sum + member.trophies, 0));
  const perMember = missing ? Math.floor(remaining / missing) : 0;
  for (let index = 0; index < missing; index++) rows.push({
    id: `${club.id}-fixture-${index}`, name: NAMES[index % NAMES.length] + (index >= NAMES.length ? index + 1 : ''),
    role: 'Member', trophies: perMember + (index < remaining % missing ? 1 : 0),
    status: index % 5 === 0 ? 'online' : index % 5 === 1 ? 'away' : 'offline',
  });
  if (player) {
    const self = rows.find(member => member.id === 'local-player');
    if (self) { self.name = player.name; self.trophies = player.trophies; }
    else rows.push({ id: 'local-player', ...player, role: 'Member', status: 'online' });
  }
  return rows;
}
