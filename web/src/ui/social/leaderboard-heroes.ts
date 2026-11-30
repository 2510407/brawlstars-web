import type { BrawlerData } from '../../game/core/types';
import { escape } from '../core/icons';
import type { BattlelogData } from '../profile/native-battlelog';
import type { NativeUI, NativeState } from '../core/native';

// libg D00D7C: rarity buckets, stable character order, four columns.
export function leaderboardHeroes(roster: readonly BrawlerData[]) {
  return roster.filter(row => row.character.Disabled !== 'true')
    .map((row, index) => ({ row, index }))
    .sort((a, b) => (a.row.rarityIndex ?? 0) - (b.row.rarityIndex ?? 0) || a.index - b.index)
    .map(({ row }) => row);
}

export function renderLeaderboardHeroes(native: NativeUI, roster: readonly BrawlerData[], portraits: BattlelogData['portraits'], selected: string, width: number, scale: number) {
  const root = 'leaderboard_character';
  const cellWidth = width / 4, cellHeight = cellWidth;
  const rows = leaderboardHeroes(roster);
  const cards = rows.map((row, index) => {
    const portrait = portraits[row.id];
    if (!portrait) throw new Error(`Leaderboard portrait is missing: ${row.id}`);
    const state: NativeState = {
      frames: new Map([[`${root}/state_bg`, row.character.Name === selected ? 1 : 0]]),
      images: new Map([[`${root}/image_ph/image_ph`, { href: portrait.path, x: portrait.offset[0], y: portrait.offset[1], width: portrait.size[0], height: portrait.size[1] }]]),
    };
    const x = width / 2 + cellWidth * (index % 4 - 1.5), y = cellHeight * (Math.floor(index / 4) + 0.5);
    return `<button type="button" aria-label="${escape(row.name)}" aria-pressed="${row.character.Name === selected}" data-action="leaderboards:hero:${escape(row.character.Name)}" style="position:absolute;left:${(x - cellWidth / 2) * scale}px;top:${(y - cellHeight / 2) * scale}px;width:${cellWidth * scale}px;height:${cellHeight * scale}px;border:0;padding:0;background:none">${native.render(cellWidth, cellHeight, [{ name: root, x: cellWidth / 2, y: cellHeight / 2 }], state)}</button>`;
  }).join('');
  return { cards, height: Math.ceil(rows.length / 4) * cellHeight * scale };
}
