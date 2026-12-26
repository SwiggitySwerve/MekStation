/** The copy of a view that leaves the server: plain JSON behind the last gate. */

type PlainRecord = Readonly<Record<string, unknown>>;

function isPlainRecord(value: unknown): value is PlainRecord {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** What JSON keeps of a value: no keys without one, for example. */
function asJson(value: unknown): unknown {
  const text = JSON.stringify(value) as string | undefined;
  return text === undefined ? undefined : JSON.parse(text);
}

const isUnknown = (entry: unknown, unknown: ReadonlySet<string>): boolean =>
  typeof entry === 'string' && unknown.has(entry);

const isShown = (
  key: string,
  held: unknown,
  unknown: ReadonlySet<string>,
): boolean => !unknown.has(key) && !isUnknown(held, unknown);

/**
 * The last gate: a copy without any value or key that is an unknown unit's
 * id, whatever rule let it through. A list loses the entry, a record the key.
 */
export function withoutUnknownUnits<T>(
  value: T,
  unknown: ReadonlySet<string>,
): T {
  const clean = (entry: unknown): unknown => {
    if (Array.isArray(entry))
      return entry.filter((item) => !isUnknown(item, unknown)).map(clean);
    if (typeof entry !== 'object' || entry === null) return entry;
    return Object.fromEntries(
      Object.entries(entry)
        .filter(([key, held]) => isShown(key, held, unknown))
        .map(([key, held]) => [key, clean(held)]),
    );
  };
  return unknown.size === 0 ? value : (clean(value) as T);
}

/**
 * The same as `withoutUnknownUnits(asJson(value), unknown)`, given that it was
 * `lastCopy` for `last`: a part that is still the same object keeps its copy.
 */
function copyAfter(
  value: unknown,
  unknown: ReadonlySet<string>,
  last: unknown,
  lastCopy: unknown,
): unknown {
  if (value === last) return lastCopy;
  if (!isPlainRecord(value) || !isPlainRecord(last) || !isPlainRecord(lastCopy))
    return withoutUnknownUnits(asJson(value), unknown);
  const copy: [string, unknown][] = [];
  for (const [key, held] of Object.entries(value)) {
    // Also keeps a key such as `valueOf` from finding what records inherit.
    if (held === undefined || !isShown(key, held, unknown)) continue;
    const part = copyAfter(held, unknown, last[key], lastCopy[key]);
    if (part !== undefined) copy.push([key, part]);
  }
  const lastKeys = Object.keys(lastCopy);
  const same =
    copy.length === lastKeys.length &&
    copy.every(
      ([key, part], index) => key === lastKeys[index] && part === lastCopy[key],
    );
  return same ? lastCopy : Object.fromEntries(copy);
}

/**
 * The copies of one audience's view while a battle goes on. The state and the
 * events of a battle are never changed in place, so the same object still has
 * the same content. Whom the gate holds back is part of a copy too: when that
 * changes, the whole view is copied again. One audience of one battle has its
 * own, or a side would be shown what another one knows.
 */
export class ViewCopy {
  private last: unknown;
  private lastCopy: unknown;
  private unknown: ReadonlySet<string> = new Set();

  public of<T>(view: T, unknown: ReadonlySet<string>): T {
    const sameGate =
      unknown.size === this.unknown.size &&
      [...unknown].every((id) => this.unknown.has(id));
    const last = sameGate ? this.last : undefined;
    const copy = copyAfter(view, unknown, last, this.lastCopy);
    this.last = view;
    this.lastCopy = copy;
    this.unknown = unknown;
    return copy as T;
  }
}
