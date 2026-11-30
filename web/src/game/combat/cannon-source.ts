import type { GameData, Row } from '../core/types';

interface CannonSource { id: string; model: string; character: Row; skin?: Row; skinConf: Row }
const ACTOR = 'ArtilleryDudeTurret';
const MODEL = '/assets/native/penny_cannon/model/penny-cannon.glb';
const sameRow = (a: Row, b: Row) => Object.keys(a).length === Object.keys(b).length
  && Object.entries(a).every(([key, value]) => b[key] === value);

export function withCannonSource(data: GameData, source: CannonSource): GameData {
  const canonical = data.schemas?.characters[ACTOR];
  if (!canonical || source.id !== ACTOR || source.model !== MODEL || !sameRow(canonical, source.character)
      || source.skin?.Name !== canonical.DefaultSkin || source.skin?.Conf !== source.skinConf.Name
      || source.skinConf.Character !== ACTOR) throw new Error('Cannon source does not match the acquired combat data');
  const prior = data.pets.find(pet => pet.id === 'cannon');
  if (prior) {
    if (prior.model !== MODEL || !sameRow(prior.character, canonical)) throw new Error('Existing cannon source changed');
    return data;
  }
  if (data.pets.some(pet => pet.character.Name === ACTOR)) throw new Error('Cannon source already has another summon identity');
  return { ...data, pets: [...data.pets, { id: 'cannon', character: canonical, model: MODEL }] };
}
