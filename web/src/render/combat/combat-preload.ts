import type { Match } from '../../game/core/match';

export function requiredCombatSummons(match: Pick<Match, 'fighters' | 'data'>) {
  const required = new Set<string>();
  for (const fighter of match.fighters) {
    for (const skill of [fighter.brawler.weapon, fighter.brawler.super]) {
      if (!skill.Projectiles || Number(skill.NumSpawns) !== 1 || Number(skill.MaxSpawns) !== 1) continue;
      const pet = match.data.pets.find(row => row.character.Name === skill.SummonedCharacters);
      if (pet && (pet.id === 'bear' || pet.id === 'turret')) required.add(pet.id);
    }
  }
  return [...required];
}
