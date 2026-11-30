import type { Row } from '../../game/core/types';

export const SPECIAL_PAINT_CODES: Readonly<Record<string, string>> = Object.freeze({
  SpringBoard: 'K', Teleport1: 'c', Teleport2: 'd', Teleport3: 'e', Teleport4: 'f', Healing: 'y',
});

export function specialPaintRows(rows: Row[], models: Record<string, string> | undefined): Row[] {
  if (!models) return [];
  return rows.flatMap(row => {
    const code = SPECIAL_PAINT_CODES[row.Name];
    if (!code || !models[row.Name] || row.MapEditorVisible?.toLowerCase() !== 'true') return [];
    return [{ ...row, SourceTileCode: row.TileCode, TileCode: code }];
  });
}

export function specialRenderModels(rows: Row[], models: Record<string, string>, paintModels: Record<string, string>): Record<string, string> {
  const spring = rows.find(row => row.Name === 'SpringBoard');
  if (spring?.CustomSCW !== 'sc3d/spring_renamed_board.glb'
      || models.special_springBoard !== '/assets/native/mapmaker_specials/models/spring_renamed_board.glb') {
    throw new Error('SpringBoard source model binding changed');
  }
  return { ...paintModels, SpringBoard: 'special_springBoard' };
}
