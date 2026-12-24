/**
 * Reads of an index or a key that must be there. Use one only where the type
 * cannot say so (a tuple, a Record over an enum or a for...of says it better)
 * and where a missing value is a fault in our own code, never for input.
 */

/** The item at `index`; throws when the list is shorter. */
export function itemAt<T>(items: ArrayLike<T>, index: number): T {
  const item = items[index];
  if (item === undefined)
    throw new RangeError(`No item ${index} in a list of ${items.length}`);
  return item;
}

/** The value under `key`; throws when the record has none. */
export function entryAt<T>(
  record: Readonly<Record<PropertyKey, T>>,
  key: PropertyKey,
): T {
  const value = record[key];
  if (value === undefined) throw new RangeError(`No entry ${String(key)}`);
  return value;
}
