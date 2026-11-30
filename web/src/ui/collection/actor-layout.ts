import { viewport, type NativeAssets } from '../shell/native-assets';
import type { PresentationSlot } from '../../render/actors/presentation';
import type { NativeUI } from '../core/native';

const ACTOR_PATHS = {
  home: 'mainscreen_center/player_1_area/area',
  hero: 'hero_screen_center/hero_item_1/hero_area', root: 'hero_screen_center'
} as const;

const measuredWidths = new WeakMap<NativeUI, number>();
export function nativeLobbyActorWidth(native: NativeUI) {
  const cached = measuredWidths.get(native);
  if (cached !== undefined) return cached;
  const parentPath = ACTOR_PATHS.home.slice(0, ACTOR_PATHS.home.lastIndexOf('/'));
  const parentId = native.findPath(parentPath), areaId = native.findPath(ACTOR_PATHS.home);
  const parent = parentId === undefined ? undefined : native.data.clips[parentId];
  if (!parent || parent.frames.length !== 1 || areaId === undefined) throw new Error('Native lobby actor area is unresolved');
  const slot = parent.names.indexOf('area'), element = parent.frames[0].find(entry => entry[0] === slot);
  const matrix = element && native.data.matrices[element[1]];
  if (!matrix) throw new Error('Native lobby actor area matrix is unresolved');
  const area = native.data.clips[areaId];
  if (!area || area.frames.length !== 1 || area.frames[0].length !== 1) throw new Error('Native lobby actor measurement graph changed');
  const [child, childMatrix] = area.frames[0][0];
  const field = native.data.texts[area.children[child]], placement = native.data.matrices[childMatrix];
  if (!field || !placement) throw new Error('Native lobby actor measurement field is unresolved');
  const { left, top, right, bottom } = field;
  const f = Math.fround;
  const xs = [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) => {
    const localX = f(f(f(placement[0] * x) + f(placement[2] * y)) + placement[4]);
    const localY = f(f(f(placement[1] * x) + f(placement[3] * y)) + placement[5]);
    return f(f(matrix[0] * localX) + f(matrix[2] * localY));
  });
  const width = Math.fround(Math.max(...xs) - Math.min(...xs));
  if (!Number.isFinite(width) || width <= 0) throw new Error('Native lobby actor width is invalid');
  measuredWidths.set(native, width);
  return width;
}

export function lobbyActorSlot(assets: NativeAssets): PresentationSlot {
  const node = document.querySelector<SVGGraphicsElement>(`.native-home [data-native-path="${ACTOR_PATHS.home}"]`);
  const matrix = node?.getScreenCTM();
  if (!matrix) throw new Error('Native lobby actor viewport is unresolved');
  const width = nativeLobbyActorWidth(assets.ui) * Math.hypot(matrix.a, matrix.b);
  return { x: matrix.e, y: matrix.f, width, height: width, context: 'home' };
}

type Affine = readonly number[];
const identity: Affine = [1, 0, 0, 1, 0, 0];
function sourceProduct(a: Affine, b: Affine) {
  const f = Math.fround, mul = (x: number, y: number) => f(f(x) * f(y));
  return [f(mul(a[0], b[0]) + mul(a[2], b[1])), f(mul(a[1], b[0]) + mul(a[3], b[1])),
    f(mul(a[0], b[2]) + mul(a[2], b[3])), f(mul(a[1], b[2]) + mul(a[3], b[3])),
    f(f(mul(a[0], b[4]) + mul(a[2], b[5])) + f(a[4])), f(f(mul(a[1], b[4]) + mul(a[3], b[5])) + f(a[5]))];
}
const heroAreas = new WeakMap<NativeUI, { x: number; y: number; height: number }>();

export function nativeHeroActorArea(native: NativeUI) {
  const cached = heroAreas.get(native);
  if (cached) return cached;
  let id = native.data.exports[ACTOR_PATHS.root], placement = [...identity];
  if (id === undefined) throw new Error('Native hero root is unresolved');
  for (const name of ACTOR_PATHS.hero.split('/').slice(1)) {
    const clip = native.data.clips[id], slot = clip?.names.indexOf(name) ?? -1;
    const element = clip?.frames[0]?.find(entry => entry[0] === slot);
    const matrix = element && native.data.matrices[element[1]];
    if (!clip || clip.frames.length !== 1 || slot < 0 || !matrix) throw new Error('Native hero actor parent is unresolved');
    placement = sourceProduct(placement, matrix); id = clip.children[slot];
  }
  const area = native.data.clips[id];
  if (!area || area.names.length !== 2 || area.names[0] !== 'hero_rotate' || area.names[1] !== 'hero_ph') throw new Error('Native hero measurement graph changed');
  const ys: number[] = [];
  const measure = (node: number, matrix: Affine, depth: number) => {
    if (depth > 3) throw new Error('Native hero measurement graph is recursive');
    const field = native.data.texts[node];
    if (field) {
      if (field.text !== '') throw new Error('Native hero measurement field is no longer empty');
      for (const x of [field.left, field.right]) for (const y of [field.top, field.bottom])
        ys.push(Math.fround(Math.fround(Math.fround(matrix[1] * Math.fround(x)) + Math.fround(matrix[3] * Math.fround(y))) + matrix[5]));
      return;
    }
    const clip = native.data.clips[node];
    if (!clip || clip.frames.length !== 1 || clip.scalingGrid) throw new Error('Native hero measurement object is unsupported');
    for (const element of clip.frames[0]) {
      const childMatrix = native.data.matrices[element[1]];
      if (!childMatrix) throw new Error('Native hero measurement matrix is missing');
      measure(clip.children[element[0]], sourceProduct(matrix, childMatrix), depth + 1);
    }
  };
  if (placement[0] !== 1 || placement[1] !== 0 || placement[2] !== 0 || placement[3] !== 1) throw new Error('Native hero area basis changed');
  measure(id, identity, 0);
  const height = Math.fround(Math.max(...ys) - Math.min(...ys));
  if (!Number.isFinite(height) || height <= 0) throw new Error('Native hero camera height is invalid');
  const result = { x: placement[4], y: placement[5], height };
  heroAreas.set(native, result); return result;
}

export function heroActorSlot(assets: NativeAssets): PresentationSlot {
  const area = nativeHeroActorArea(assets.heroUI), v = viewport(), size = area.height * v.scale;
  return { x: (Math.floor(v.width / 2) + area.x) * v.scale, y: (Math.floor(v.height / 2) + area.y) * v.scale, width: size, height: size, context: 'hero' };
}
