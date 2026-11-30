import type { Arena, GameData } from '../../game/core/types';
import type { NativeUI } from '../core/native';

// libg 9A4E74: eight-neighbour connections; out-of-map neighbours connect.
export function mapPreviewConnection(rows: readonly string[], x: number, y: number) {
  const code = rows[y][x], w = rows[0].length, h = rows.length;
  const same = (dx: number, dy: number) => x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || rows[y + dy][x + dx] === code;
  const n = same(0, -1), e = same(1, 0), s = same(0, 1), west = same(-1, 0);
  const mask = Number(!n) | Number(!e) << 1 | Number(!s) << 2 | Number(!west) << 3;
  const suffix = ['mid', 'top', 'right', 'topright', 'bot', 'topbot', 'botright', 'rightend', 'left', 'topleft', 'leftright', 'topend', 'botleft', 'leftend', 'botend', 'single'][mask];
  const corners = [[west && n, -1, -1], [n && e, 1, -1], [e && s, 1, 1], [s && west, -1, 1]] as const;
  const missing = corners.map(([active, dx, dy], i) => active && !same(dx, dy) ? i + 1 : '').join('');
  return missing ? `${suffix === 'mid' ? '' : suffix}c${missing}` : suffix;
}

export function eventMapPreview(native: NativeUI, data: GameData, arena: Arena) {
  const theme = data.themes.find(row => row.source.Name === arena.LocationTheme)?.source;
  if (!theme || !arena.rows.length) throw new Error('Event map source is missing');
  const width = arena.rows[0].length, height = arena.rows.length;
  const tiles = new Map(data.tiles.filter(row => row.TileCode && row.BaseExportName && row.BaseExportName !== 'custom').map(row => [row.TileCode, row]));
  const definitions: string[] = [], ids = new Map<string, string>(), layers: string[] = [], ground: string[] = [], fillers: string[] = [], markers: string[] = [];
  let spawnCount = 0;
  const place = (name: string, x: number, y: number) => {
    if (native.data.exports[name] === undefined) throw new Error(`Native map preview sprite is missing: ${name}`);
    let id = ids.get(name);
    if (!id) {
      id = `event-map-sprite-${ids.size}`; ids.set(name, id);
      definitions.push(`<g id="${id}">${native.fragment(name)}</g>`);
    }
    layers.push(`<use href="#${id}" transform="translate(${x} ${y}) scale(0.05)"/>`);
  };
  const bg = `rgb(${theme.MapPreviewBGColorRed},${theme.MapPreviewBGColorGreen},${theme.MapPreviewBGColorBlue})`;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const code = arena.rows[y][x], tile = tiles.get(code);
    if (code !== 'J') ground.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${bg}"/>`);
    // libg 99F14C draws the authored filler sprite on equal-parity cells.
    if (code !== 'J' && (x & 1) === (y & 1)) { place('tile_filler', x, y); fillers.push(layers.pop()!); }
    if (tile) {
      const base = tile.BaseExportName, suffix = mapPreviewConnection(arena.rows, x, y);
      const names = [`${theme.TileSetPrefix}${base}_${suffix}_1`, `${theme.TileSetPrefix}${base}_mid_1`, `${base}_${suffix}_1`, `${base}_mid_1`, `${theme.TileSetPrefix}${base}`, base];
      const sprite = names.find(name => native.data.exports[name] !== undefined);
      // 9A4E74 returns no object when a decoration has no authored preview.
      if (sprite) place(sprite, x, y);
    }
    if (code === '1' || code === '2' && arena.GameModeVariation !== 'Showdown') {
      place(`icon_hud_spawn_${arena.GameModeVariation === 'Showdown' ? 'neutral' : code === '1' ? 'team' : 'enemy'}`, x + 0.5, y + 0.5); markers.push(layers.pop()!);
      spawnCount++;
    }
  }
  layers.push(...markers);
  if (arena.GameModeVariation === 'BrawlBall') {
    place(theme.MapPreviewGoal1ExportName, 6, 2);
    place(theme.MapPreviewGoal2ExportName, 6, 30);
    place(theme.MapPreviewBallExportName, Math.floor(width / 2), Math.floor(height / 2));
  } else if (arena.GameModeVariation === 'GemGrab') {
    place(theme.MapPreviewGemGrabSpawnHoleExportName, width / 2, height / 2);
  } else if (arena.GameModeVariation === 'Bounty') place('icon_hud_bounty', width / 2, height / 2);
  return { width, height, spawnCount, markup: `<defs>${definitions.join('')}</defs>${ground.join('')}${fillers.join('')}${layers.join('')}` };
}
