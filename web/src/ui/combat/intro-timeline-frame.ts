/** Profile card clips are one-shot, not continuously looping. */
export function introNestedFrame(elapsed: number, fps: number, count: number, oneShot: boolean): number {
  const frame = Math.floor(Math.max(0, elapsed) * fps + 1e-7);
  return oneShot ? Math.min(count - 1, frame) : frame % count;
}
/** Phase boundaries are monotonic even when the simulation skips frames. */
export function introStage(frame:number, rosterStart:number, goStart:number):'overview'|'roster'|'start' {
  return frame<rosterStart?'overview':frame<goStart?'roster':'start';
}
export function introCountdown(remaining:number):number {
  return Math.max(1,Math.min(5,Math.ceil(remaining-1)));
}
