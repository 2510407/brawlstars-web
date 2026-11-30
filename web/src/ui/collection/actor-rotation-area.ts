import type { NativeUI, NativeState } from '../core/native';

export function bindActorRotationArea(native: NativeUI, state: NativeState, path: string, context: 'home' | 'hero' | 'profile') {
  const id = native.findPath(path);
  if (id === undefined) throw new Error(`Native actor rotation area is missing: ${path}`);
  const measure = (id: number, depth = 0): number[][] => {
    if (depth > 8) throw new Error('Native actor rotation area is recursive');
    const text = native.data.texts[id];
    if (text) return [[text.left, text.top], [text.right, text.top], [text.left, text.bottom], [text.right, text.bottom]];
    const clip = native.data.clips[id];
    if (!clip) { const [l, t, r, b] = native.sourceBounds(id); return [[l, t], [r, t], [l, b], [r, b]]; }
    return clip.frames[0].flatMap(([child, matrix]) => {
      const m = native.data.matrices[matrix];
      return measure(clip.children[child], depth + 1).map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    });
  };
  const points = measure(id);
  const left = Math.min(...points.map(p => p[0])), top = Math.min(...points.map(p => p[1]));
  const right = Math.max(...points.map(p => p[0])), bottom = Math.max(...points.map(p => p[1]));
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) throw new Error('Native actor rotation bounds are invalid');
  (state.fragments ??= new Map()).set(path, `<rect data-actor-rotation="${context}" x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="transparent" style="pointer-events:all;touch-action:none;cursor:grab"/>`);
}
