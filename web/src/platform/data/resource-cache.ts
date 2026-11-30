export class ResourceCache<T> {
  private readonly entries = new Map<string, { request: Promise<T>; value?: T }>();
  private disposed = false;

  constructor(private readonly limit: number, private readonly release: (value: T) => void,
    private readonly protectedResource: (value: T) => boolean = () => false) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid resource cache limit');
  }

  load(key: string, prepare: () => Promise<T>): Promise<T> {
    if (this.disposed) return Promise.reject(new Error('Resource cache is disposed'));
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key); this.entries.set(key, existing);
      return existing.request;
    }
    const entry: { request: Promise<T>; value?: T } = { request: Promise.resolve().then(prepare).then(value => {
      if (this.disposed) { this.release(value); throw new Error('Resource cache was disposed during loading'); }
      entry.value = value;
      for (const [id, cached] of this.entries) {
        if (this.entries.size <= this.limit) break;
        if (id !== key && cached.value !== undefined && !this.protectedResource(cached.value)) {
          this.entries.delete(id); this.release(cached.value);
        }
      }
      return value;
    }).catch(error => { if (this.entries.get(key) === entry) this.entries.delete(key); throw error; }) };
    this.entries.set(key, entry);
    return entry.request;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.entries.values()) if (entry.value !== undefined) this.release(entry.value);
    this.entries.clear();
  }
}
