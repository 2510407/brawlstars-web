/** Profile card clips are one-shot, not continuously looping. */
export function introNestedFrame(elapsed: number, fps: number, count: number, oneShot: boolean): number {
  const frame = Math.floor(Math.max(0, elapsed) * fps + 1e-7);
  return oneShot ? Math.min(count - 1, frame) : frame % count;
}
