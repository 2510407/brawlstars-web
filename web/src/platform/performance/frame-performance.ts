/** Frame-time sampling and conservative dynamic-resolution control.
 * Independent of the rendering engine, so desktop and mobile share the same policy.
 */
export interface FrameStats {
  fps: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  stalls: number;
  scale: number;
}

const SCALES = [1, 0.9, 0.8, 0.7] as const;
const WINDOW_MS = 1000;
const MAX_SAMPLES = 360;

export class FramePerformance {
  private samples: number[] = [];
  private duration = 0;
  private eligible = true;
  private level = 0;
  private overloadWindows = 0;
  private recoveryWindows = 0;

  get scale(): number { return SCALES[this.level]; }

  /** Ignore timing across intentional pauses, loading transitions and hidden tabs. */
  resetWindow() {
    this.samples.length = 0;
    this.duration = 0;
    this.eligible = true;
    this.overloadWindows = 0;
    this.recoveryWindows = 0;
  }

  record(gapMs: number, mayAdjust = true): FrameStats | null {
    if (!Number.isFinite(gapMs) || gapMs <= 0) return null;
    this.samples.push(gapMs);
    this.duration += gapMs;
    this.eligible &&= mayAdjust;
    if (this.duration < WINDOW_MS && this.samples.length < MAX_SAMPLES) return null;
    const sorted = this.samples.sort((a, b) => a - b);
    const count = sorted.length;
    const percentile = (p: number) => sorted[Math.max(0, Math.ceil(count * p) - 1)];
    const p50Ms = percentile(0.5), p95Ms = percentile(0.95);
    const maxMs = sorted[count - 1], stalls = sorted.filter(gap => gap >= 50).length;
    const slowFraction = sorted.filter(gap => gap > 24).length / count;
    const fps = count * 1000 / this.duration;
    if (this.eligible && count >= 10) {
      const overloaded = p50Ms > 19.5 || (p95Ms > 26 && slowFraction >= 0.15);
      const recovered = p50Ms <= 17.5 && p95Ms <= 19.5 && stalls === 0;
      this.overloadWindows = overloaded ? this.overloadWindows + 1 : 0;
      this.recoveryWindows = recovered ? this.recoveryWindows + 1 : 0;
      if (this.overloadWindows >= 2 && this.level < SCALES.length - 1) {
        this.level++;
        this.overloadWindows = this.recoveryWindows = 0;
      } else if (this.recoveryWindows >= 6 && this.level > 0) {
        this.level--;
        this.overloadWindows = this.recoveryWindows = 0;
      }
    } else {
      this.overloadWindows = this.recoveryWindows = 0;
    }
    this.samples.length = 0;
    this.duration = 0;
    this.eligible = true;
    return { fps, p50Ms, p95Ms, maxMs, stalls, scale: this.scale };
  }
}
