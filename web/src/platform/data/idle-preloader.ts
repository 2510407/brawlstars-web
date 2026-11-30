export type PreloadTask = () => Promise<unknown>;
export type IdleSchedule = (run: () => void) => () => void;

export class IdlePreloader {
  private readonly queued = new Map<string, PreloadTask>();
  private readonly completed = new Set<string>();
  private active: string | null = null;
  private cancelScheduled: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly schedule: IdleSchedule, private readonly enabled: () => boolean) {}

  enqueue(key: string, task: PreloadTask) {
    if (this.disposed || this.completed.has(key) || this.active === key) return;
    this.queued.set(key, task);
    this.resume();
  }

  resume() {
    if (this.disposed || this.active || this.cancelScheduled || !this.queued.size || !this.enabled()) return;
    this.cancelScheduled = this.schedule(() => {
      this.cancelScheduled = null;
      if (this.disposed || !this.enabled()) return;
      const [key, task] = this.queued.entries().next().value!;
      this.queued.delete(key);
      this.active = key;
      void Promise.resolve().then(task).then(() => {
        if (!this.disposed) this.completed.add(key);
      }, () => {}).finally(() => {
        this.active = null;
        this.resume();
      });
    });
  }

  dispose() {
    this.disposed = true;
    this.cancelScheduled?.();
    this.cancelScheduled = null;
    this.queued.clear();
    this.completed.clear();
  }
}
