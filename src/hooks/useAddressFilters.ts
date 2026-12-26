import type { Dispatch, SetStateAction } from 'react';

import { useRouter, type NextRouter } from 'next/router';
import { useEffect, useState } from 'react';

type Query = NextRouter['query'];
type Filters<T> = { readonly [K in keyof T]: string };

const keysOf = <T extends Filters<T>>(empty: T) =>
  Object.keys(empty) as (keyof T & string)[];

/** The filters an address holds, with those of `empty` for the rest. */
function filtersOf<T extends Filters<T>>(query: Query, empty: T): T {
  const found = { ...empty };
  for (const key of keysOf(empty)) {
    const value = query[key];
    if (typeof value === 'string') found[key] = value as T[typeof key];
  }
  return found;
}

/**
 * The filters of a list, kept in the page address, so going back to the list
 * finds them again. The keys of `empty` belong to the filters; the rest of the
 * address stays as it is. `empty` must be the same object on every render.
 */
export function useAddressFilters<T extends Filters<T>>(
  empty: T,
): [T, Dispatch<SetStateAction<T>>] {
  const router = useRouter();
  const { isReady, query } = router;
  const [filters, setFilters] = useState(() => filtersOf(query, empty));
  /** A page loaded from the server learns its address only after it is drawn. */
  const [read, setRead] = useState(isReady);

  useEffect(() => {
    if (!isReady || read) return;
    setFilters(filtersOf(query, empty));
    setRead(true);
  }, [isReady, read, query, empty]);

  useEffect(() => {
    if (!read) return;
    const keys = keysOf(empty);
    if (keys.every((key) => (query[key] ?? '') === filters[key])) return;
    const next = { ...query };
    for (const key of keys) {
      if (filters[key]) next[key] = filters[key];
      else delete next[key];
    }
    void router.replace({ pathname: router.pathname, query: next }, undefined, {
      shallow: true,
      scroll: false,
    });
  }, [read, query, filters, empty, router]);

  return [filters, setFilters];
}
