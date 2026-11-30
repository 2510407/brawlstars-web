import { decodeTileByte } from '../../game/arena/tile-decoder';

export function springPlacementStates(cell96: number): readonly [number, number, number, number] {
  if (!Number.isInteger(cell96) || cell96 < -0x80000000 || cell96 > 0x7fffffff) throw new RangeError('SpringBoard state must be int32');
  return [(cell96 + 1) & 7, (7 - cell96) & 7, (3 - cell96) & 7, (cell96 - 3) & 7];
}

const SPRING_BYTES = 'KUHPLOGZ';
export function springPlacementCodes(currentCode: string): readonly string[] {
  if (currentCode.length !== 1) throw new RangeError('Current tile must be one byte');
  const current = decodeTileByte(currentCode.charCodeAt(0));
  const state = current.status === 'resolved' && current.identity === 'SpringBoard' ? current.orientationIndex : -1;
  return springPlacementStates(state).map(index => SPRING_BYTES[index]);
}
