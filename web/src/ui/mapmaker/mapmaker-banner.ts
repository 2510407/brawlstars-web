import type { NativeUI } from '../core/native';

export const MAPMAKER_THEME_BANNERS: Readonly<Record<string, string>> = {
  Default: 'event_canyon_banner', DefaultShowdown: 'event_stormvalley_banner',
  Mine: 'event_gemmine_banner', Grassfield: 'event_brawlball_banner',
};
type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
function compose(a: Matrix, b: Matrix): Matrix {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}
function transformed(bounds: readonly number[], m: Matrix) {
  const points = [bounds[0], bounds[2]].flatMap(x => [bounds[1], bounds[3]].map(y => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]));
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}

export function mapMakerBannerBounds(native: NativeUI, name: string): number[] {
  const root = native.data.exports[name];
  if (root === undefined) throw new Error(`Map Maker banner is missing: ${name}`);
  const walk = (id: number, transform: Matrix, stack: Set<number>): number[] | null => {
    if (stack.has(id)) throw new Error('Map Maker banner graph has a cycle');
    const clip = native.data.clips[id];
    if (!clip) return null;
    const next = new Set(stack).add(id);
    let mask = false;
    for (const [index, matrixIndex] of clip.frames[0]) {
      const child = clip.children[index], kind = native.data.modifiers[child];
      if (kind === 38) { mask = true; continue; }
      if (kind === 39 || kind === 40) continue;
      const matrix = native.data.matrices[matrixIndex];
      if (!matrix) throw new Error('Map Maker banner matrix is missing');
      const placed = compose(transform, matrix);
      if (mask) return transformed(native.sourceBounds(child), placed);
      const found = walk(child, placed, next);
      if (found) return found;
    }
    return null;
  };
  const bounds = walk(root, IDENTITY, new Set());
  if (!bounds || !bounds.every(Number.isFinite) || bounds[2] <= bounds[0] || bounds[3] <= bounds[1]) throw new Error(`Map Maker banner mask is unavailable: ${name}`);
  return bounds;
}

export function mapMakerBannerFragment(native: NativeUI, theme: string, width: number, height: number): string {
  const name = MAPMAKER_THEME_BANNERS[theme];
  if (!name || ![width, height].every(value => Number.isFinite(value) && value > 0)) throw new Error('Map Maker banner selection is unavailable');
  const bounds = mapMakerBannerBounds(native, name);
  const sx = width / (bounds[2] - bounds[0]), sy = height / (bounds[3] - bounds[1]);
  return `<g data-mapmaker-banner="${name}" transform="scale(${sx} ${sy})">${native.fragment(name)}</g>`;
}
