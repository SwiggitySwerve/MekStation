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

const canonicalImages = new WeakSet<object>();

/**
 * The frozen value that canonical JSON text stands for. `isCanonicalImage`
 * recognises it, so a reader need not copy or canonicalize it again.
 */
export function canonicalImage(canonicalText: string): unknown {
  const image: unknown = deepFreeze(JSON.parse(canonicalText));
  if (image !== null && typeof image === 'object') canonicalImages.add(image);
  return image;
}

/** Built by `canonicalImage` or marked as part of one; never a caller's own freeze. */
export function isCanonicalImage(value: unknown): boolean {
  return (
    value !== null && typeof value === 'object' && canonicalImages.has(value)
  );
}

/**
 * Mark an object as canonical because it is a property of a canonical image,
 * or holds only properties copied from one. Freezes it. An object with any
 * other prototype is left unmarked: copying a `__proto__` key by assignment
 * sets the prototype, and the full check must see that.
 */
export function markCanonicalPart(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  if (Object.getPrototypeOf(value) !== Object.prototype) return;
  canonicalImages.add(Object.freeze(value));
}

/** `value` is a plain data copy of the canonical `image`, in any key order. */
export function matchesCanonicalImage(value: unknown, image: unknown): boolean {
  if (value === image) return true;
  if (
    value === null ||
    image === null ||
    typeof value !== 'object' ||
    typeof image !== 'object'
  )
    return false;
  if (Array.isArray(image)) {
    return (
      Array.isArray(value) &&
      value.length === image.length &&
      image.every((entry, index) => matchesCanonicalImage(value[index], entry))
    );
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) return false;
  const keys = Object.keys(value);
  if (
    keys.length !== Object.keys(image).length ||
    Reflect.ownKeys(value).length !== keys.length
  )
    return false;
  return keys.every(
    (key) =>
      Object.hasOwn(image, key) &&
      matchesCanonicalImage(
        (value as Record<string, unknown>)[key],
        (image as Record<string, unknown>)[key],
      ),
  );
}
