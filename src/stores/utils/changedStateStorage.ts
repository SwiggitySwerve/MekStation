/**
 * Browser storage for a persisted store that skips a write which would store
 * what the browser already holds.
 *
 * Zustand's persist turns a store into text and writes it whole after every
 * `set`, also after one that changed no saved field (a flag, an error list).
 * Such a write is left out only when both hold:
 * - the store hands over the very state object written last
 *   (`partializeFields`), and
 * - the browser still holds the exact text of that write.
 * So a write that failed, or that another window replaced, is made again.
 */
import { createJSONStorage, type PersistStorage } from 'zustand/middleware';

import { lifecycleAwareStorage } from './lifecycleAwareStorage';

/** JSON over `lifecycleAwareStorage`, for one store. */
export function changedStateStorage<S>(): PersistStorage<S> | undefined {
  const storage = createJSONStorage<S>(() => lifecycleAwareStorage);
  let written: { readonly state: S; readonly text: string } | null = null;
  return (
    storage && {
      ...storage,
      setItem: (name, value) => {
        if (
          written?.state === value.state &&
          lifecycleAwareStorage.holds(name, written.text)
        ) {
          return;
        }
        written = null;
        const text = JSON.stringify(value);
        lifecycleAwareStorage.setItem(name, text);
        written = { state: value.state, text };
      },
    }
  );
}

/**
 * A persist `partialize` that reads only `fields` of the store and returns the
 * same object as last time while those are unchanged. Stored values are never
 * changed in place, so the same references mean the same text.
 */
export function partializeFields<T, K extends keyof T, S>(
  fields: readonly K[],
  partialize: (state: Pick<T, K>) => S,
): (state: T) => S {
  let last: { readonly state: T; readonly result: S } | null = null;
  return (state) => {
    if (last && fields.every((field) => last?.state[field] === state[field])) {
      return last.result;
    }
    last = { state, result: partialize(state) };
    return last.result;
  };
}
