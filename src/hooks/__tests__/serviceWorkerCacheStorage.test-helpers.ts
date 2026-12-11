/** One named cache in a CacheStorage fake. */
export interface FakeCache<Req, Res> {
  match: (request: Req, options: CacheQueryOptions) => Promise<Res | undefined>;
}

/**
 * CacheStorage.match for the service worker test fakes, with the spec's
 * semantics: a named lookup reads only that cache and never creates it;
 * without a name, every cache is searched in creation order. The other options
 * (ignoreVary, ignoreSearch, ignoreMethod) reach each per-cache lookup.
 */
export async function cacheStorageMatch<Req, Res>(
  caches: ReadonlyMap<string, FakeCache<Req, Res>>,
  request: Req,
  options: MultiCacheQueryOptions = {},
): Promise<Res | undefined> {
  const { cacheName, ...queryOptions } = options;
  if (cacheName !== undefined) {
    return caches.get(cacheName)?.match(request, queryOptions);
  }
  for (const cache of caches.values()) {
    const found = await cache.match(request, queryOptions);
    if (found) return found;
  }
  return undefined;
}
