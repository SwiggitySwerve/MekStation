/** A map that keeps at most `limit` values and drops the one unread longest. */
export class RecentCache<V> {
  // A Map lists its keys in the order they were set, oldest first.
  private readonly values = new Map<string, V>();

  constructor(private readonly limit: number) {}

  get size(): number {
    return this.values.size;
  }

  /** The value under `key`, which then counts as just used. */
  get(key: string): V | undefined {
    const value = this.values.get(key);
    if (value !== undefined) {
      this.values.delete(key);
      this.values.set(key, value);
    }
    return value;
  }

  set(key: string, value: V): void {
    this.values.delete(key);
    this.values.set(key, value);
    if (this.values.size <= this.limit) return;
    for (const oldest of this.values.keys()) {
      this.values.delete(oldest);
      return;
    }
  }

  delete(key: string): void {
    this.values.delete(key);
  }

  clear(): void {
    this.values.clear();
  }
}
