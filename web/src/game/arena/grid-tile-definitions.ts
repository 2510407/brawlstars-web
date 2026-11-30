import type { Row } from '../core/types';
import { decodeTileByte } from './tile-decoder';

export function tileCodeFootprint(code: string): 1 | 2 {
  return 'GHKLOPUZcdefy'.includes(code) && code.length === 1 ? 2 : 1;
}

export function gridTileDefinitions(tiles: Row[]): Map<string, Row> {
  const definitions = new Map(tiles.filter(row => row.TileCode !== '-').map(row => [row.TileCode, row]));
  const named = new Map(tiles.map(row => [row.Name, row]));
  const open = named.get('Open');
  if (open?.TileCode === '.') {
    definitions.set('.', open);
    for (const code of '0123456789') definitions.set(code, open);
  }
  for (let byte = 0; byte <= 255; byte++) {
    const decoded = decodeTileByte(byte);
    if (decoded.status !== 'resolved') continue;
    const name = decoded.identity === 'Teleport' ? `Teleport${decoded.variant}` : decoded.identity;
    const row = named.get(name);
    if (row) definitions.set(String.fromCharCode(byte), row);
  }
  return definitions;
}
