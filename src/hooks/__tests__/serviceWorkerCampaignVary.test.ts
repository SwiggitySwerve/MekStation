/**
 * S1b matrix row E, unit half: the shipped worker must not hand a campaign body
 * fetched for a newer reader to a client that did not ask for that reader level.
 *
 * One worker controls every tab, so a tab still running an older bundle shares
 * its caches with a new one. The worker used to store every ok same-origin GET
 * (`networkFirst`) and replay it offline, and only the server's
 * `Vary: X-MekStation-Lifecycle-Rules` kept reader levels apart. API GETs are
 * now network-only (W1.2-swapicache): the worker leaves them to the browser, so
 * no campaign body is stored or replayed at any reader level, including one an
 * older worker stored. This runs the REAL worker source against a Cache API
 * fake that honours Vary the way browsers do; the browser half is the
 * Playwright spec `e2e/campaign-lifecycle-sw-vary.spec.ts`.
 *
 * @spec openspec/changes/add-contract-lifecycle-s1b/specs/mission-contracts/spec.md
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const HEADER = 'X-MekStation-Lifecycle-Rules';
const ORIGIN = 'http://127.0.0.1:3642';

interface FakeRequest {
  url: string;
  method: string;
  destination: string;
  mode: string;
  headers: { get: (name: string) => string | null };
}

interface FakeResponse {
  ok: boolean;
  status: number;
  body: string;
  headers: { get: (name: string) => string | null };
  clone: () => FakeResponse;
  text: () => Promise<string>;
}

function headersOf(values: Record<string, string>) {
  const lower = new Map(
    Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return { get: (name: string) => lower.get(name.toLowerCase()) ?? null };
}

function request(path: string, headers: Record<string, string> = {}) {
  return {
    url: `${ORIGIN}${path}`,
    method: 'GET',
    destination: '',
    mode: 'cors',
    headers: headersOf(headers),
  } as FakeRequest;
}

function response(
  body: string,
  headers: Record<string, string> = {},
  status = 200,
): FakeResponse {
  const self: FakeResponse = {
    ok: status >= 200 && status < 300,
    status,
    body,
    headers: headersOf(headers),
    clone: () => response(body, headers, status),
    text: async () => body,
  };
  return self;
}

/** A Cache API fake that applies the spec's Vary matching (and `ignoreVary`). */
function varyAwareCache() {
  const entries: { request: FakeRequest; response: FakeResponse }[] = [];
  const matchCalls: unknown[] = [];
  return {
    matchCalls,
    entries,
    put: async (req: FakeRequest, res: FakeResponse) => {
      entries.push({ request: req, response: res });
    },
    match: async (req: FakeRequest, options?: { ignoreVary?: boolean }) => {
      matchCalls.push(options ?? null);
      for (const entry of entries) {
        if (entry.request.url !== req.url) continue;
        const vary = entry.response.headers.get('Vary');
        const tokens = (vary ?? '')
          .split(',')
          .map((token) => token.trim())
          .filter(Boolean);
        const matches =
          options?.ignoreVary === true ||
          tokens.every((token) =>
            token === '*'
              ? false
              : entry.request.headers.get(token) === req.headers.get(token),
          );
        if (matches) return entry.response.clone();
      }
      return undefined;
    },
  };
}

/**
 * The worker's context, built the way #3315's `serviceWorkerCaching.test.ts`
 * builds it: the script URL carries the build (`?build=`), and caches are
 * per name (`mekstation-runtime-<build>`), so a test can see which cache a
 * campaign GET reads and that it never reaches into another build's cache.
 */
function workerHarness(build: string | null) {
  let handleFetch:
    | ((event: {
        request: FakeRequest;
        clientId: string;
        waitUntil: (p: Promise<unknown>) => void;
        respondWith: (p: Promise<FakeResponse>) => void;
      }) => void)
    | undefined;
  const named = new Map<string, ReturnType<typeof varyAwareCache>>();
  const cacheNamed = (name: string) => {
    let entry = named.get(name);
    if (!entry) {
      entry = varyAwareCache();
      named.set(name, entry);
    }
    return entry;
  };
  const runtimeName = `mekstation-runtime-${build ?? 'unversioned'}`;
  const cache = cacheNamed(runtimeName);
  const caches = {
    open: jest.fn(async (name: string) => cacheNamed(name)),
    keys: jest.fn(async () => [...named.keys()]),
    delete: jest.fn(async (name: string) => named.delete(name)),
    // Like CacheStorage.match: a named lookup reads only that cache and never
    // creates it; without a name, every cache is searched in order. The other
    // options (ignoreVary) reach the per-cache lookup, as in the spec.
    match: jest.fn(
      async (
        req: FakeRequest,
        options?: { cacheName?: string; ignoreVary?: boolean },
      ) => {
        const { cacheName, ...matchOptions } = options ?? {};
        if (cacheName !== undefined) {
          return named.get(cacheName)?.match(req, matchOptions);
        }
        for (const entry of named.values()) {
          const found = await entry.match(req, matchOptions);
          if (found) return found;
        }
        return undefined;
      },
    ),
  };
  const network = jest.fn<Promise<FakeResponse>, [FakeRequest]>();
  runInNewContext(
    readFileSync(resolve(process.cwd(), 'public/service-worker.js'), 'utf8'),
    {
      URL,
      setTimeout,
      clearTimeout,
      location: { origin: ORIGIN },
      self: {
        location: {
          href: `${ORIGIN}/service-worker.js${build === null ? '' : `?build=${encodeURIComponent(build)}`}`,
        },
        clients: {
          matchAll: jest.fn(async () => []),
          claim: jest.fn(async () => undefined),
        },
        skipWaiting: jest.fn(async () => undefined),
        addEventListener: (name: string, handler: typeof handleFetch) => {
          if (name === 'fetch') handleFetch = handler;
        },
      },
      caches,
      fetch: network,
    },
  );
  /** What the page gets: the worker's response, or the network's when the worker leaves the request alone. */
  function dispatch(req: FakeRequest): Promise<FakeResponse> {
    let result: Promise<FakeResponse> | undefined;
    if (!handleFetch) throw new Error('no fetch handler');
    handleFetch({
      request: req,
      clientId: 'current-page',
      waitUntil: () => undefined,
      respondWith: (promise) => {
        result = promise;
      },
    });
    return result ?? network(req);
  }
  const stored = () =>
    [...named.values()].reduce(
      (count, entry) => count + entry.entries.length,
      0,
    );
  return { dispatch, network, cache, caches, runtimeName, cacheNamed, stored };
}

describe.each([
  ['a versioned build', 'b1'],
  ['an unversioned build', null],
])(
  'service worker and the campaign reader-level cache key (%s)',
  (_label, build) => {
    const PATH = '/api/campaigns/c1';
    const workerHarnessFor = () => workerHarness(build);
    const V2_BODY = '{"body":{"missions":[["m",{"lifecycleRulesVersion":2}]]}}';

    it('does not store a level 2 body, so a header-less request offline gets nothing', async () => {
      const worker = workerHarnessFor();
      // A newer client fetches with header 2 and the server varies on it.
      worker.network.mockResolvedValueOnce(response(V2_BODY, { Vary: HEADER }));
      const online = await worker.dispatch(request(PATH, { [HEADER]: '2' }));
      expect(await online.text()).toBe(V2_BODY);
      expect(worker.stored()).toBe(0);

      // Offline: an older bundle (no header) must NOT get that body.
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(worker.dispatch(request(PATH))).rejects.toThrow('OFFLINE');
    });

    it('does not replay it to a client declaring a lower level either', async () => {
      const worker = workerHarnessFor();
      worker.network.mockResolvedValueOnce(response(V2_BODY, { Vary: HEADER }));
      await worker.dispatch(request(PATH, { [HEADER]: '2' }));
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(
        worker.dispatch(request(PATH, { [HEADER]: '1' })),
      ).rejects.toThrow('OFFLINE');
    });

    it('does not replay it to the same reader level offline (API GETs are network-only)', async () => {
      const worker = workerHarnessFor();
      worker.network.mockResolvedValueOnce(response(V2_BODY, { Vary: HEADER }));
      await worker.dispatch(request(PATH, { [HEADER]: '2' }));
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(
        worker.dispatch(request(PATH, { [HEADER]: '2' })),
      ).rejects.toThrow('OFFLINE');
    });

    it('never stores a refusal (not ok), so a 426 is never replayed', async () => {
      const worker = workerHarnessFor();
      worker.network.mockResolvedValueOnce(
        response('{"kind":"refused"}', { Vary: HEADER }, 426),
      );
      await worker.dispatch(request(PATH));
      expect(worker.stored()).toBe(0);
    });

    it('never matches a cache for a campaign GET, and never with ignoreVary', async () => {
      const worker = workerHarnessFor();
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(worker.dispatch(request(PATH))).rejects.toThrow('OFFLINE');
      expect(worker.caches.open).not.toHaveBeenCalled();
      expect(worker.caches.match).not.toHaveBeenCalled();
      expect(worker.cache.matchCalls).toHaveLength(0);
      expect(
        readFileSync(
          resolve(process.cwd(), 'public/service-worker.js'),
          'utf8',
        ),
      ).not.toMatch(/ignoreVary/);
    });

    it('never serves a body an older worker stored, in this build cache or an older one', async () => {
      const worker = workerHarnessFor();
      // Bodies stored before API GETs became network-only, without Vary.
      const older = worker.cacheNamed('mekstation-runtime-older-build');
      await older.put(request(PATH, { [HEADER]: '2' }), response(V2_BODY, {}));
      await worker.cache.put(request(PATH), response(V2_BODY, {}));
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(worker.dispatch(request(PATH))).rejects.toThrow('OFFLINE');
      expect(worker.caches.open).not.toHaveBeenCalled();
      expect(worker.caches.match).not.toHaveBeenCalled();
      expect(older.matchCalls).toHaveLength(0);
      expect(worker.cache.matchCalls).toHaveLength(0);
    });

    it('control: the same harness sees a non-API GET stored and replayed offline (the fake is not vacuous)', async () => {
      const worker = workerHarnessFor();
      worker.network.mockResolvedValueOnce(response(V2_BODY, {}));
      await worker.dispatch(request('/data/lifecycle.json', { [HEADER]: '2' }));
      expect(worker.cache.entries).toHaveLength(1);
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      const replayed = await worker.dispatch(request('/data/lifecycle.json'));
      expect(await replayed.text()).toBe(V2_BODY);
    });

    it('per-build caching (#3315): a non-API GET reads only this build runtime cache, never an older build cache', async () => {
      const worker = workerHarnessFor();
      // An older build left a body in its own runtime cache, without Vary.
      const older = worker.cacheNamed('mekstation-runtime-older-build');
      await older.put(request('/data/lifecycle.json'), response(V2_BODY, {}));
      worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(
        worker.dispatch(request('/data/lifecycle.json')),
      ).rejects.toThrow('OFFLINE');
      const opened = worker.caches.open.mock.calls.map(([name]) => name);
      expect(opened.length).toBeGreaterThan(0);
      expect(opened.every((name) => name === worker.runtimeName)).toBe(true);
      // Covers both read paths: older.match after caches.open, and
      // caches.match(request, { cacheName }) as matchOldAsset reads.
      expect(older.matchCalls).toHaveLength(0);
    });
  },
);
