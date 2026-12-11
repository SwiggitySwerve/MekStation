/**
 * The CacheStorage.match fake that the service worker suites share must keep
 * the spec's semantics, or those suites stop seeing which cache a read reached.
 */
import {
  cacheStorageMatch,
  type FakeCache,
} from './serviceWorkerCacheStorage.test-helpers';

function cacheHolding(body: string | undefined) {
  const cache = {
    match: jest.fn<Promise<string | undefined>, [string, CacheQueryOptions]>(
      async () => body,
    ),
  };
  return cache satisfies FakeCache<string, string>;
}

describe('cacheStorageMatch', () => {
  it('reads only the named cache, even when an earlier cache holds the request', async () => {
    const earlier = cacheHolding('EARLIER');
    const named = cacheHolding(undefined);
    const caches = new Map([
      ['earlier', earlier],
      ['named', named],
    ]);
    expect(
      await cacheStorageMatch(caches, '/a.js', { cacheName: 'named' }),
    ).toBeUndefined();
    expect(earlier.match).not.toHaveBeenCalled();
    expect(named.match).toHaveBeenCalledTimes(1);
  });

  it('returns nothing for a cache name that does not exist, and creates nothing', async () => {
    const other = cacheHolding('OTHER');
    const caches = new Map([['other', other]]);
    expect(
      await cacheStorageMatch(caches, '/a.js', { cacheName: 'missing' }),
    ).toBeUndefined();
    expect([...caches.keys()]).toEqual(['other']);
    expect(other.match).not.toHaveBeenCalled();
  });

  it('searches every cache in creation order without a name', async () => {
    const empty = cacheHolding(undefined);
    const caches = new Map([
      ['empty', empty],
      ['first', cacheHolding('FIRST')],
      ['second', cacheHolding('SECOND')],
    ]);
    expect(await cacheStorageMatch(caches, '/a.js')).toBe('FIRST');
    expect(empty.match).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a named lookup', { cacheName: 'only' }],
    ['a search of every cache', {}],
  ])(
    'passes the other options to the per-cache lookup in %s',
    async (_label, naming) => {
      const only = cacheHolding('HIT');
      await cacheStorageMatch(new Map([['only', only]]), '/a.js', {
        ...naming,
        ignoreVary: true,
        ignoreSearch: true,
      });
      expect(only.match).toHaveBeenCalledWith('/a.js', {
        ignoreVary: true,
        ignoreSearch: true,
      });
    },
  );
});
