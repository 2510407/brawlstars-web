import type { NativeData } from '../core/native';

export function buffiesDisplayBounds(data: NativeData, id: number, frame = 0): [number, number, number, number] {
  const points: [number, number][] = (data.shapes[id] ?? []).flatMap(command => command.vertices.map(v => [v[0], v[1]] as [number, number]));
  const clip = data.clips[id];
  for (const [child, matrix, color] of clip?.frames[frame] ?? []) {
    if (data.colors[color][3] === 0 || data.modifiers[clip.children[child]] !== undefined) continue;
    const bounds = buffiesDisplayBounds(data, clip.children[child]), m = data.matrices[matrix];
    for (const x of [bounds[0], bounds[2]]) for (const y of [bounds[1], bounds[3]]) points.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  }
  const text = data.texts[id];
  if (text) points.push([text.left, text.top], [text.right, text.bottom]);
  if (!points.length) return [0, 0, 0, 0];
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}
