/** A disposable local profile, with optional write interruption.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
export interface ITestStorage extends Storage {
  failAfterWrites: number | null;
}

export function memoryStorage(
  initial: Record<string, string> = {},
): ITestStorage {
  const map = new Map(Object.entries(initial));
  let writes = 0;
  const storage = {
    failAfterWrites: null as number | null,
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem(key: string, value: string) {
      if (
        storage.failAfterWrites !== null &&
        writes >= storage.failAfterWrites
      ) {
        throw new DOMException('Storage is full', 'QuotaExceededError');
      }
      writes += 1;
      map.set(key, String(value));
    },
  };
  return storage;
}
