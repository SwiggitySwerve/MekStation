/** The difference between two views, and a view with a difference applied. */
import type { FogViewChange } from '@/types/gameplay/FogView';

type JsonRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Changes that turn `before` into `after`. Lists are replaced whole. */
export function viewChanges(
  before: unknown,
  after: unknown,
): readonly FogViewChange[] {
  const changes: FogViewChange[] = [];
  addChanges(before, after, [], changes);
  return changes;
}

/**
 * Adds the changes below `at`. Each event compares two whole views that are
 * nearly the same, so `at` is one shared path, copied only into a change.
 */
function addChanges(
  before: unknown,
  after: unknown,
  at: string[],
  changes: FogViewChange[],
): void {
  if (before === after) return;
  if (!isRecord(before) || !isRecord(after)) {
    if (JSON.stringify(before) !== JSON.stringify(after))
      changes.push({ at: [...at], to: after });
    return;
  }
  for (const key of Object.keys(before))
    if (!Object.hasOwn(after, key))
      changes.push({ at: [...at, key], gone: true });
  for (const key of Object.keys(after)) {
    at.push(key);
    if (Object.hasOwn(before, key))
      addChanges(before[key], after[key], at, changes);
    else changes.push({ at: [...at], to: after[key] });
    at.pop();
  }
}

/** `value` with the change made. Untouched parts keep their identity. */
function withChange(
  value: unknown,
  change: FogViewChange,
  depth: number,
): unknown {
  const key = change.at[depth];
  if (key === undefined) return 'to' in change ? change.to : undefined;
  const copy: Record<string, unknown> = isRecord(value) ? { ...value } : {};
  const next = withChange(
    Object.hasOwn(copy, key) ? copy[key] : undefined,
    change,
    depth + 1,
  );
  delete copy[key];
  if (next === undefined) return copy;
  // defineProperty: a key such as `__proto__` stays an ordinary entry.
  return Object.defineProperty(copy, key, {
    value: next,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export function applyViewChanges(
  view: unknown,
  changes: readonly FogViewChange[],
): unknown {
  return changes.reduce<unknown>(
    (current, change) => withChange(current, change, 0),
    view,
  );
}
