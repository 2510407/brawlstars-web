import type { NativeUI } from '../core/native';

export const MAPMAKER_PALETTE = {
  sourceSha256: '5d84a93ecfd3b61710cb1f44a198dd0544a8839e98e03523c91d3140138fc812',
  scrollRoot: 'map_editor_tile_palette',
  scrollLeft: 100,
  scrollYOffset: -30,
  scrollHeightExtra: 40,
  itemX: 50,
  itemY: 65,
  removeX: 50,
  removeYOffset: 35,
  cachedButtonFrame: 1,
} as const;

export function mapMakerPaletteViewport(native: NativeUI, height: number) {
  if (native.data.source.sourceSha256 !== MAPMAKER_PALETTE.sourceSha256 || !Number.isFinite(height) || height <= 0) throw new Error('Map Maker palette source or viewport changed');
  const clip = native.data.clips[native.data.exports[MAPMAKER_PALETTE.scrollRoot]];
  const slot = clip?.names.indexOf('scroll_area');
  const placement = slot === undefined ? undefined : clip.frames[0].find(entry => entry[0] === slot);
  const matrix = placement && native.data.matrices[placement[1]];
  const field = slot === undefined ? undefined : native.data.texts[clip.children[slot]];
  if (!matrix || !field) throw new Error('Map Maker palette scroll field is missing');
  return {
    left: MAPMAKER_PALETTE.scrollLeft,
    top: Math.floor(Math.fround(Math.fround(height) + Math.fround(matrix[5] + MAPMAKER_PALETTE.scrollYOffset))),
    height: field.bottom - field.top + MAPMAKER_PALETTE.scrollHeightExtra,
    removeX: MAPMAKER_PALETTE.removeX,
    removeY: Math.floor(Math.fround(Math.fround(height + MAPMAKER_PALETTE.removeYOffset) + matrix[5])),
  };
}

export function mapMakerPaletteBounds(native: NativeUI, root: string): [number, number, number, number] {
  if (native.data.source.sourceSha256 !== MAPMAKER_PALETTE.sourceSha256) throw new Error('Map Maker palette source changed');
  const points: [number, number][] = [];
  const walk = (id: number, matrix: number[], path: string, ancestors: Set<number>) => {
    if (ancestors.has(id)) throw new Error('Map Maker palette graph contains a cycle');
    const field = native.data.texts[id];
    const local = field ? [[field.left, field.top], [field.left, field.bottom], [field.right, field.top], [field.right, field.bottom]]
      : (native.data.shapes[id] ?? []).flatMap(shape => shape.vertices.map(vertex => [vertex[0], vertex[1]]));
    for (const [x, y] of local) points.push([matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
    const clip = native.data.clips[id];
    if (!clip) return;
    const frame = path === `${root}/button` ? MAPMAKER_PALETTE.cachedButtonFrame : 0;
    if (!clip.frames[frame]) throw new Error('Map Maker palette constructor pose is missing');
    const next = new Set(ancestors).add(id);
    for (const [child, transform, color] of clip.frames[frame]) {
      if (native.data.colors[color][3] === 0) continue;
      const m = native.data.matrices[transform], [a, b, c, d, tx, ty] = matrix;
      walk(clip.children[child], [a*m[0]+c*m[1], b*m[0]+d*m[1], a*m[2]+c*m[3], b*m[2]+d*m[3], a*m[4]+c*m[5]+tx, b*m[4]+d*m[5]+ty], `${path}/${clip.names[child] || `@${child}`}`, next);
    }
  };
  const id = native.data.exports[root];
  if (id === undefined) throw new Error(`Map Maker palette export is missing: ${root}`);
  walk(id, [1, 0, 0, 1, 0, 0], root, new Set());
  const bounds: [number, number, number, number] = [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
  if (!bounds.every(Number.isFinite) || bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) throw new Error('Map Maker palette geometry is unresolved');
  return bounds;
}
