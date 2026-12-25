export interface IParseStore {
  /** The stored result for this text, or `compute(suffix, text)`. */
  get<T>(
    relFile: string,
    text: string,
    compute: (suffix: string, text: string) => T,
  ): T;
  /** Adds this run's new results to the pack; does nothing without any. */
  save(): void;
}

export function nameSuffix(relFile: string): string;
export function openParseStore(
  name: string,
  sources: readonly string[],
  options?: { maxEntries?: number },
): IParseStore;
