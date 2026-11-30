export class LoadingProgress {
  private frame = 0;
  private percent = 0;

  update(progress: number, frameCount: number, allowFrameRewind = false) {
    if (!Number.isFinite(progress)) throw new Error('Loading progress is not finite');
    if (!Number.isSafeInteger(frameCount) || frameCount < 2 || frameCount > 32767) throw new Error('Invalid loading progress frame count');
    const fraction = Math.fround(Math.min(1, Math.max(0, progress / 100)));
    const frame = Math.trunc(Math.fround(fraction * (frameCount - 1) + 0.5));
    this.frame = allowFrameRewind ? frame : Math.max(this.frame, frame);
    this.percent = Math.max(this.percent, Math.trunc(Math.fround(fraction * 100)));
    return { frame: this.frame, percent: this.percent };
  }
}
