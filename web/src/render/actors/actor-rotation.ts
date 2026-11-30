// libg 70.647.1: DD7A90 (drag), DD79B4 (release), DD7DCC (update).
export const ACTOR_ROTATION = { threshold: 7, degreesPerUnit: 2, maxStep: 55, returnDelay: 3, returnRate: 1199.9998779296875, tick: 1 / 60 } as const;
const f = Math.fround;

export class ActorRotation {
  angle = 0;
  velocity = 0;
  private origin = 0;
  private current = 0;
  private previous = 0;
  private samples = [0, 0, 0, 0];
  private sample = 0;
  private age = 0;
  private decay = 0;
  private held = false;
  private dragging = false;
  private elapsed = 0;

  begin(x: number) {
    this.origin = this.current = this.previous = f(x);
    this.held = true; this.dragging = false; this.velocity = 0;
  }
  move(x: number) {
    if (!this.held || !Number.isFinite(x)) return;
    const delta = f(f(x) - this.origin);
    if (Math.abs(delta) <= ACTOR_ROTATION.threshold && !this.dragging) return;
    if (!this.dragging) this.previous = f(f(x) + (delta > ACTOR_ROTATION.threshold ? -ACTOR_ROTATION.threshold : ACTOR_ROTATION.threshold));
    this.current = f(x); this.dragging = true;
  }
  release() {
    if (this.dragging) {
      // The native release reads the next ring slot, then update averages all four.
      const speed = Math.abs(this.samples[this.sample]);
      this.decay = speed > 54 ? f(0.12) : speed > 27.5 ? f(0.4) : speed > f(55 * f(1 / 6)) ? f(1.5) : 10;
    }
    this.held = false;
  }
  cancel() { this.held = this.dragging = false; this.velocity = 0; this.samples.fill(0); }
  update(dt: number) {
    if (!Number.isFinite(dt) || dt <= 0) return this.angle;
    // Native motion is evaluated at 60 Hz; consume browser frames at that cadence.
    this.elapsed += Math.min(dt, 0.25);
    while (this.elapsed + 1e-9 >= ACTOR_ROTATION.tick) { this.step(ACTOR_ROTATION.tick); this.elapsed -= ACTOR_ROTATION.tick; }
    return this.angle;
  }
  private step(dt: number) {
    if (this.held) {
      this.age = 0;
      if (this.dragging) {
        const delta = f(this.current - this.previous); this.previous = this.current;
        this.velocity = Math.max(-ACTOR_ROTATION.maxStep, Math.min(ACTOR_ROTATION.maxStep, f(delta * ACTOR_ROTATION.degreesPerUnit)));
        this.samples[this.sample] = this.velocity; this.sample = (this.sample + 1) & 3;
        this.angle = f(this.angle + this.velocity);
      } else this.samples.fill(0);
    } else if (this.dragging) {
      this.velocity = f(f(f(this.samples[0] + this.samples[1]) + f(this.samples[2] + this.samples[3])) * 0.25);
      this.age = 0; this.dragging = false;
    } else {
      this.angle = f(this.angle + this.velocity);
      this.velocity = f(f(Math.exp(f(-f(this.decay * this.age)))) * this.velocity);
      if (this.age > ACTOR_ROTATION.returnDelay && this.angle !== 0) {
        const target = this.angle > 180 ? 360 : 0;
        this.angle = Math.abs(f(this.angle - target)) <= f(0.01) ? target
          : f(f(this.angle * f(f(f(dt) * ACTOR_ROTATION.returnRate) - 1) + target) / f(f(dt) * ACTOR_ROTATION.returnRate));
      }
    }
    this.age = f(this.age + f(dt));
    if (this.angle >= 360) this.angle = f(this.angle - 360);
    else if (this.angle < 0) this.angle = f(this.angle + 360);
  }
}
