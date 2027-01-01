/** The difference between two views, and a view with a difference applied. */
import type { FogViewChange } from '@/types/gameplay/FogView';

import { isRecord } from './shownEvents.rule';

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

/**
 * `value` with the change made. Untouched parts keep their identity. Parts in
 * `made` were copied for this call and nobody else holds them, so they are
 * changed in place; anything else, a value just told included, is copied.
 */
function withChange(
  value: unknown,
  change: FogViewChange,
  depth: number,
  made: Set<unknown>,
): unknown {
  const key = change.at[depth];
  if (key === undefined) return 'to' in change ? change.to : undefined;
  const copy = (
    made.has(value) ? value : isRecord(value) ? { ...value } : {}
  ) as Record<string, unknown>;
  made.add(copy);
  const next = withChange(
    Object.hasOwn(copy, key) ? copy[key] : undefined,
    change,
    depth + 1,
    made,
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
  const made = new Set<unknown>();
  return changes.reduce<unknown>(
    (current, change) => withChange(current, change, 0, made),
    view,
  );
}
