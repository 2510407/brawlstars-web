const INT32_MAX = 0x7fffffff;
const INT16_MAX = 0x7fff;

function requireDatasetInteger(name: string, value: number, max: number): void {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(`invalid Trophy World ${name}`);
  }
}

export function trophyMarkerFrame(peak: number, start: number, end: number, frameCount: number): number {
  requireDatasetInteger('peak', peak, INT32_MAX);
  requireDatasetInteger('start', start, INT32_MAX);
  requireDatasetInteger('end', end, INT32_MAX);
  if (start > end) throw new RangeError('invalid Trophy World interval');
  if (!Number.isInteger(frameCount) || frameCount < 1 || frameCount > INT16_MAX) {
    throw new RangeError('invalid Trophy World frame count');
  }

  let progress = 0;
  if (peak > start) {
    progress = 1;
    if (end > peak) {
      progress = Math.fround(Math.fround(peak - start) / Math.fround(end - start));
    }
  }
  const lastFrame = frameCount - 1;
  const scaledFrame = Math.fround(progress * Math.fround(lastFrame));
  return Math.min(lastFrame, Math.max(0, Math.trunc(scaledFrame)));
}
