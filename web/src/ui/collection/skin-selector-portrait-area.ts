import { NativeUI, type NativeData } from '../core/native';
import type { SkinSelectorBounds } from './skin-selector-layout';

export function skinSelectorPortraitArea(data: NativeData) {
  const native = new NativeUI(data), root = 'skin_selector_item_container/reward_item';
  const parentId = native.findPath(root), actorId = native.findPath(root + '/hero_ph');
  if (parentId !== 31542 || actorId !== 31150) throw new Error('Skin portrait source bindings changed');
  const parent = data.clips[parentId], actorSlot = parent.names.indexOf('hero_ph');
  let capture = false, points: [number, number][] = [], active: [number, number][] | null = null;
  for (const [slot, matrix] of parent.frames[0]) {
    const child = parent.children[slot], modifier = data.modifiers[child], m = data.matrices[matrix];
    if (modifier === 38) { capture = true; points = []; continue; }
    if (modifier === 39) { capture = false; active = points; continue; }
    if (modifier === 40) { active = null; continue; }
    if (slot === actorSlot) {
      if (!active?.length) throw new Error('Skin portrait mask is missing');
      const determinant = m[0] * m[3] - m[1] * m[2];
      if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-8) throw new Error('Skin portrait transform is singular');
      const local = active.map(([x, y]) => [
        (m[3] * (x - m[4]) - m[2] * (y - m[5])) / determinant,
        (-m[1] * (x - m[4]) + m[0] * (y - m[5])) / determinant,
      ]);
      const image: SkinSelectorBounds = [Math.min(...local.map(p => p[0])), Math.min(...local.map(p => p[1])),
        Math.max(...local.map(p => p[0])), Math.max(...local.map(p => p[1]))];
      return { reference: native.sourceBounds(actorId) as SkinSelectorBounds, image };
    }
    if (capture) {
      const bounds = native.sourceBounds(child);
      for (const x of [bounds[0], bounds[2]]) for (const y of [bounds[1], bounds[3]])
        points.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    }
  }
  throw new Error('Skin portrait viewer placement is missing');
}
