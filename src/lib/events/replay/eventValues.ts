/** Freeze a detached, acyclic event value before exposing it.
 * @spec openspec/specs/event-store/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Take the same detached JSON image that the next process will read. */
export function eventStorageCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}
