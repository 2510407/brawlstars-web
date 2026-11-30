import type { ClipPart } from '../combat/combat-clip';

export function sameClipParts(previous: readonly ClipPart[], next: readonly ClipPart[]): boolean {
  if (previous.length !== next.length) return false;
  for (let i = 0; i < previous.length; i++) {
    const a = previous[i], b = next[i];
    if (a.path !== b.path || a.shape !== b.shape || a.blend !== b.blend) return false;
    for (let j = 0; j < 6; j++) if (!sameJsonNumber(a.matrix[j], b.matrix[j])) return false;
    for (let j = 0; j < 7; j++) if (!sameJsonNumber(a.color[j], b.color[j])) return false;
    if (a.mask === undefined || b.mask === undefined) {
      if (a.mask !== b.mask) return false;
    } else if (!sameClipParts(a.mask, b.mask)) return false;
  }
  return true;
}

function sameJsonNumber(a: number, b: number): boolean {
  return a === b || (!Number.isFinite(a) && !Number.isFinite(b));
}
