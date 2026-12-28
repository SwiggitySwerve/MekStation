import type Router from 'next/dist/shared/lib/router/router';

import { markAssetError } from 'next/dist/client/route-loader';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

import { cacheStorageMatch } from './serviceWorkerCacheStorage.test-helpers';

interface WorkerRequest {
  url: string;
  method: string;
  destination: string;
  mode: string;
}

interface WorkerFetchEvent {
  request?: WorkerRequest;
  clientId?: string;
  respondWith?: (response: Promise<AssetResponse>) => void;
  waitUntil: (promise: Promise<unknown>) => void;
  data?: { type: string; build?: string };
  source?: { id: string };
  ports?: { postMessage: (message: unknown) => void }[];
}

interface AssetResponse {
  ok: boolean;
  /** Cache that served this response; absent for network responses. */
  cache?: string;
  text: () => Promise<string>;
  clone: () => AssetResponse;
}

function assetResponse(body: string): AssetResponse {
  return {
    ok: true,
    text: async () => body,
    clone: () => assetResponse(body),
  };
}

type Storage = Map<string, Map<string, AssetResponse>>;

/** Run Next's actual route-error boundary with an observable navigation target. */
function nextRouteRecovery() {
  const routerFile = require.resolve('next/dist/shared/lib/router/router');
  const routerSource = readFileSync(routerFile, 'utf8');
  const exports: { default?: typeof Router } = {};
  const location = { href: 'http://127.0.0.1:3642/' };
  runInNewContext(routerSource, {
    exports,
    module: { exports },
    require: createRequire(routerFile),
    process: { env: { NODE_ENV: 'production' } },
    window: { location },
    location,
    console,
  });
  if (!exports.default) throw new Error('Next did not export its Pages Router');
  const router = Object.create(exports.default.prototype) as Router;
  Object.defineProperties(router, {
    asPath: { value: '/' },
    locale: { value: undefined },
  });
  return { router, location };
}

function workerHarness(
  cachedBody: string | null = 'OLD_BUILD',
  build: string | null = 'production-build-id',
  storage: Storage = new Map(),
  clientIds: string[] = [],
  {
    reportedBuilds = {},
    closeAfterReport = [],
    holdTimers = false,
    putGate,
  }: {
    /** Build each client reports when asked; a client not listed never answers. */
    reportedBuilds?: Record<string, string>;
    /** Clients that close right after answering REPORT_BUILD. */
    closeAfterReport?: string[];
    /** Worker timers never fire, so only answers can end a wait. */
    holdTimers?: boolean;
    /** Holds every cache write until it resolves. */
    putGate?: Promise<void>;
  } = {},
) {
  const handlers = new Map<string, (event: WorkerFetchEvent) => void>();
  const kept: Promise<unknown>[] = [];
  const clients = clientIds.map((id) => ({
    id,
    postMessage: jest.fn((message: { type: string }) => {
      const build = reportedBuilds[id];
      if (message.type !== 'REPORT_BUILD' || build === undefined) return;
      queueMicrotask(() => {
        handlers.get('message')?.({
          data: { type: 'BUILD_READY', build },
          source: { id },
          waitUntil: (promise) => kept.push(promise),
        });
        if (closeAfterReport.includes(id))
          clients.splice(
            clients.findIndex((client) => client.id === id),
            1,
          );
      });
    }),
  }));
  const reportWaits: number[] = [];
  const network = jest.fn(async () => assetResponse('CURRENT_BUILD'));
  const cacheFor = (name: string) => {
    let entries = storage.get(name);
    if (!entries) {
      entries = new Map();
      storage.set(name, entries);
    }
    const contents = entries;
    return {
      keys: async () => [...contents.keys()].map((url) => ({ url })),
      delete: async (request: WorkerRequest) => contents.delete(request.url),
      match: async (request: WorkerRequest | string) => {
        // A URL string asks for one precached file: no stand-in body for it.
        if (typeof request === 'string')
          return contents.get(`http://127.0.0.1:3642${request}`)?.clone();
        const hit =
          contents.get(request.url)?.clone() ??
          (cachedBody === null ? undefined : assetResponse(cachedBody));
        return hit && { ...hit, cache: name };
      },
      put: async (request: WorkerRequest, response: AssetResponse) => {
        await putGate;
        contents.set(request.url, response);
      },
      addAll: jest.fn(async (urls: string[]) => {
        for (const url of urls)
          contents.set(
            `http://127.0.0.1:3642${url}`,
            assetResponse(`PRECACHED ${url}`),
          );
      }),
    };
  };
  const caches = {
    open: jest.fn(async (name: string) => cacheFor(name)),
    keys: jest.fn(async () => [...storage.keys()]),
    delete: jest.fn(async (name: string) => storage.delete(name)),
    match: jest.fn((request: WorkerRequest, options?: MultiCacheQueryOptions) =>
      cacheStorageMatch(
        new Map([...storage.keys()].map((name) => [name, cacheFor(name)])),
        request,
        options,
      ),
    ),
  };
  const claim = jest.fn(async () => undefined);
  const skipWaiting = jest.fn(async () => undefined);

  runInNewContext(
    readFileSync(resolve(process.cwd(), 'public/service-worker.js'), 'utf8'),
    {
      URL,
      setTimeout: (callback: () => void, ms: number) => {
        reportWaits.push(ms);
        return holdTimers ? undefined : setTimeout(callback, 0);
      },
      clearTimeout,
      location: { origin: 'http://127.0.0.1:3642' },
      self: {
        location: {
          href: `http://127.0.0.1:3642/service-worker.js${build === null ? '' : `?build=${encodeURIComponent(build)}`}`,
        },
        clients: { matchAll: jest.fn(async () => [...clients]), claim },
        skipWaiting,
        addEventListener: (
          name: string,
          handler: (event: WorkerFetchEvent) => void,
        ) => {
          handlers.set(name, handler);
        },
      },
      caches,
      fetch: network,
    },
  );

  function dispatch(
    path: string,
    destination = 'script',
    options: Partial<WorkerRequest> = {},
    clientId = 'current-page',
  ) {
    const request: WorkerRequest = {
      url: `http://127.0.0.1:3642${path}`,
      method: 'GET',
      destination,
      mode: 'cors',
      ...options,
    };
    let response: Promise<AssetResponse> | undefined;
    const handleFetch = handlers.get('fetch');
    if (!handleFetch)
      throw new Error('Worker did not register a fetch handler');
    handleFetch({
      request,
      clientId,
      waitUntil: (promise) => kept.push(promise),
      respondWith: (promise) => {
        response = promise;
      },
    });
    return response;
  }

  async function lifecycle(
    name: string,
    data?: WorkerFetchEvent['data'],
    clientId = 'current-page',
  ) {
    const pending: Promise<unknown>[] = [];
    handlers.get(name)?.({
      data,
      source: { id: clientId },
      waitUntil: (promise) => pending.push(promise),
    });
    await Promise.all(pending);
    await Promise.all(kept);
  }

  function sheetCache(build: string) {
    const postMessage = jest.fn();
    handlers.get('message')?.({
      data: { type: 'RECORD_SHEET_CACHE', build },
      source: { id: 'current-page' },
      ports: [{ postMessage }],
      waitUntil: (promise) => kept.push(promise),
    });
    return postMessage.mock.calls;
  }
  return {
    sheetCache,
    dispatch,
    network,
    caches,
    storage,
    lifecycle,
    clients,
    claim,
    skipWaiting,
    kept,
    reportWaits,
  };
}

/** Reports 'WAITING' when the lifecycle work is still pending after 50 ms. */
function settledOrWaiting(work: Promise<unknown>): Promise<unknown> {
  return Promise.race([
    work.then(() => 'SETTLED'),
    new Promise((resolve) => setTimeout(() => resolve('WAITING'), 50)),
  ]);
}

describe('shipped service worker asset delivery', () => {
  it('identifies the runtime cache for sheet reads only for the matching production build', () => {
    const active = workerHarness(null, 'build-B');
    expect(active.sheetCache('build-B')).toEqual([
      ['mekstation-runtime-build-B'],
    ]);
    expect(active.sheetCache('build-A')).toEqual([[null]]);
    expect(
      workerHarness(null, 'development').sheetCache('development'),
    ).toEqual([[null]]);
    expect(active.network).not.toHaveBeenCalled();
  });
  it.each([
    ['/_next/static/chunks/pages/_app.js', 'script'],
    ['/_next/static/chunks/webpack.js', 'script'],
    ['/_next/static/css/app.css', 'style'],
    ['/_next/static/development/_buildManifest.js', 'script'],
    ['/_next/static/development/_ssgManifest.js', 'script'],
    ['/_next/webpack-hmr', ''],
  ])(
    'delivers current network bytes for development asset %s',
    async (path, destination) => {
      const worker = workerHarness('OLD_BUILD', 'development');
      expect(await (await worker.dispatch(path, destination))?.text()).toBe(
        'CURRENT_BUILD',
      );
      worker.network.mockResolvedValueOnce(assetResponse('NEXT_BUILD'));
      expect(await (await worker.dispatch(path, destination))?.text()).toBe(
        'NEXT_BUILD',
      );
      expect(worker.network).toHaveBeenCalledWith(
        expect.objectContaining({ url: `http://127.0.0.1:3642${path}` }),
        { cache: 'no-store' },
      );
      expect(worker.caches.open).not.toHaveBeenCalled();
    },
  );

  it('rejects failed development delivery instead of returning stale bytes', async () => {
    const worker = workerHarness('OLD_BUILD', 'development');
    worker.network.mockRejectedValueOnce(new Error('NETWORK_OFFLINE'));
    await expect(
      worker.dispatch('/_next/static/chunks/pages/_app.js'),
    ).rejects.toThrow('NETWORK_OFFLINE');
  });

  it.each([
    ['/_next/static/chunks/123-a0b1c2d3e4f5.js', 'script'],
    ['/_next/static/chunks/pages/_app-a0b1c2d3e4f5.js', 'script'],
    ['/_next/static/css/a0b1c2d3e4f5.css', 'style'],
    ['/_next/static/production-build-id/_buildManifest.js', 'script'],
    ['/vendor/custom.js', 'script'],
    ['/theme/custom.css', 'style'],
    ['/_next/static/chunks/custom.wasm', 'script'],
  ])(
    'retains cached production or unknown asset behavior for %s',
    async (path, destination) => {
      const worker = workerHarness();
      expect(await (await worker.dispatch(path, destination))?.text()).toBe(
        'OLD_BUILD',
      );
    },
  );

  it.each([
    ['/_next/static/chunks/123-a0b1c2d3e4f5.js', 'script'],
    ['/_next/static/css/a0b1c2d3e4f5.css', 'style'],
  ])(
    'keeps cached production asset available during a stalled network: %s',
    async (path, destination) => {
      const worker = workerHarness();
      worker.network.mockImplementationOnce(
        () => new Promise<AssetResponse>(() => {}),
      );
      expect(await (await worker.dispatch(path, destination))?.text()).toBe(
        'OLD_BUILD',
      );
    },
  );

  it.each([
    ['/icons/icon.svg', 'image'],
    ['/fonts/app.woff2', 'font'],
  ])('preserves cache-first static assets: %s', async (path, destination) => {
    const worker = workerHarness('CACHED_STATIC');
    expect(await (await worker.dispatch(path, destination))?.text()).toBe(
      'CACHED_STATIC',
    );
    expect(worker.network).not.toHaveBeenCalled();
  });

  it.each(['build-A', 'development'])(
    'answers a page navigation with the offline page when the server cannot be reached (%s)',
    async (build) => {
      const worker = workerHarness('CACHED_DOCUMENT', build);
      await worker.lifecycle('install');
      worker.network.mockRejectedValueOnce(new Error('NETWORK_OFFLINE'));
      const response = await worker.dispatch('/customizer', 'document', {
        mode: 'navigate',
      });
      expect(await response?.text()).toBe('PRECACHED /offline.html');
    },
  );

  it('passes a server error page through to a navigation', async () => {
    const worker = workerHarness(null, 'build-A');
    await worker.lifecycle('install');
    worker.network.mockResolvedValueOnce({
      ...assetResponse('SERVER_ERROR'),
      ok: false,
    });
    const response = await worker.dispatch('/customizer', 'document', {
      mode: 'navigate',
    });
    expect(await response?.text()).toBe('SERVER_ERROR');
  });

  it.each(['/_next/data/build-A/customizer.json', '/record-sheets/a.html'])(
    'keeps the network failure for a request that is not a navigation: %s',
    async (path) => {
      const worker = workerHarness('CACHED_DOCUMENT', 'build-A');
      await worker.lifecycle('install');
      worker.network.mockRejectedValueOnce(new Error('NETWORK_OFFLINE'));
      await expect(worker.dispatch(path, '')).rejects.toThrow(
        'NETWORK_OFFLINE',
      );
    },
  );

  it('keeps the network failure when the offline page is not cached, never other HTML', async () => {
    const worker = workerHarness('CACHED_DOCUMENT');
    worker.network.mockRejectedValueOnce(new Error('NETWORK_OFFLINE'));
    await expect(
      worker.dispatch('/customizer', 'document', { mode: 'navigate' }),
    ).rejects.toThrow('NETWORK_OFFLINE');
  });

  it('does not intercept cross-origin or non-GET requests', () => {
    const worker = workerHarness();
    expect(
      worker.dispatch('/_next/static/chunks/pages/_app.js', 'script', {
        url: 'https://other.example/_next/static/chunks/pages/_app.js',
      }),
    ).toBeUndefined();
    expect(
      worker.dispatch('/api/units', '', { method: 'POST' }),
    ).toBeUndefined();
    expect(worker.network).not.toHaveBeenCalled();
    expect(worker.caches.open).not.toHaveBeenCalled();
  });
});

describe('API GETs are network-only', () => {
  it.each([
    '/api/campaigns',
    '/api/campaigns/c1',
    '/api/units/custom/u1',
    '/api/units?id=atlas-as7-d',
    '/api/catalog',
    '/api/multiplayer/auth/local-seats',
  ])('leaves %s to the browser without reading or writing a cache', (path) => {
    const worker = workerHarness(null, 'build-A');
    expect(worker.dispatch(path, '')).toBeUndefined();
    expect(worker.network).not.toHaveBeenCalled();
    expect(worker.caches.open).not.toHaveBeenCalled();
    expect(worker.caches.match).not.toHaveBeenCalled();
  });

  it.each([
    ['build-B', 'mekstation-runtime-build-A'],
    ['build-A', 'mekstation-runtime-build-A'],
    [null, 'mekstation-runtime-unversioned'],
  ])(
    'never serves an API body an earlier worker stored (worker %s, entry in %s)',
    (build, cacheName) => {
      const url = 'http://127.0.0.1:3642/api/campaigns/c1';
      const storage: Storage = new Map([
        [cacheName, new Map([[url, assetResponse('STORED_CAMPAIGN')]])],
      ]);
      const worker = workerHarness(null, build, storage);
      expect(worker.dispatch('/api/campaigns/c1', '')).toBeUndefined();
      expect(worker.network).not.toHaveBeenCalled();
      expect(worker.caches.open).not.toHaveBeenCalled();
      expect(worker.caches.match).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['/miniatures/a.board.glb', ''],
    ['/miniature-mounts/b.webp', 'image'],
  ])(
    'retains web %s offline but respects desktop no-store',
    async (path, destination) => {
      const web = workerHarness(null, 'build-A');
      web.network.mockResolvedValueOnce(assetResponse('model'));
      expect(await (await web.dispatch(path, destination))?.text()).toBe(
        'model',
      );
      web.network.mockRejectedValueOnce(new Error('OFFLINE'));
      expect(await (await web.dispatch(path, destination))?.text()).toBe(
        'model',
      );
      const desktop = workerHarness(null, 'build-A');
      desktop.network.mockResolvedValueOnce(
        Object.assign(assetResponse('local'), {
          headers: { get: () => 'private, no-store' },
        }),
      );
      expect(await (await desktop.dispatch(path, destination))?.text()).toBe(
        'local',
      );
      desktop.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(desktop.dispatch(path, destination)).rejects.toThrow(
        'OFFLINE',
      );
    },
  );

  it('serves versioned miniature GLBs cache-first on repeat loads and still clears on REMOVE_MINIATURES', async () => {
    const path = '/miniatures/atlas-r3.board.glb?v=0123456789abcdef';
    const worker = workerHarness(null, 'build-A');
    worker.network.mockResolvedValueOnce(assetResponse('mesh-bytes'));
    expect(await (await worker.dispatch(path, ''))?.text()).toBe('mesh-bytes');
    expect(worker.network).toHaveBeenCalledTimes(1);

    // Repeat fetch serves directly from cache without hitting the network again.
    expect(await (await worker.dispatch(path, ''))?.text()).toBe('mesh-bytes');
    expect(worker.network).toHaveBeenCalledTimes(1);

    // Removing miniatures evicts the cached entry.
    await worker.lifecycle('message', { type: 'REMOVE_MINIATURES' });
    worker.network.mockResolvedValueOnce(assetResponse('mesh-bytes-2'));
    expect(await (await worker.dispatch(path, ''))?.text()).toBe(
      'mesh-bytes-2',
    );
    expect(worker.network).toHaveBeenCalledTimes(2);
  });

  it('Remove clears old miniature cache entries but keeps other assets', async () => {
    const origin = 'http://127.0.0.1:3642';
    const cache = new Map(
      [
        '/miniatures/a.studio.glb?v=1',
        '/miniature-mounts/b.webp',
        '/manifest.json',
      ].map((path) => [origin + path, assetResponse('old')]),
    );
    const worker = workerHarness(
      null,
      'build-A',
      new Map([['mekstation-runtime-older', cache]]),
    );
    await worker.lifecycle('message', { type: 'REMOVE_MINIATURES' });
    expect([...cache.keys()]).toEqual([origin + '/manifest.json']);
  });

  it('still caches a non-API GET and replays it offline', async () => {
    const worker = workerHarness(null, 'build-A');
    worker.network.mockResolvedValueOnce(assetResponse('MANIFEST'));
    expect(await (await worker.dispatch('/manifest.json', ''))?.text()).toBe(
      'MANIFEST',
    );
    worker.network.mockRejectedValueOnce(new Error('OFFLINE'));
    const offline = await worker.dispatch('/manifest.json', '');
    expect(await offline?.text()).toBe('MANIFEST');
    expect(offline?.cache).toBe('mekstation-runtime-build-A');
  });

  it('does not treat a path that only starts with "/api" as an API route', async () => {
    const worker = workerHarness(null, 'build-A');
    await worker.dispatch('/apidocs.json', '');
    expect(worker.caches.open).toHaveBeenCalledWith(
      'mekstation-runtime-build-A',
    );
  });
});

describe('build-scoped chunk caching and deployment', () => {
  const chunk = '/_next/static/chunks/0-jtjk4f1h6z3.js';

  it('hard-navigates an open old-build tab to its intended route when its never-loaded chunk was removed', async () => {
    const old = workerHarness(null, 'build-A');
    await old.dispatch(chunk, 'script', {}, 'old-tab');
    const unvisitedChunk = '/_next/static/chunks/087w_7_qpb0a8.js';
    const target = '/unvisited-route?view=details#equipment';
    expect(
      [...old.storage.values()].some((cache) =>
        cache.has(`http://127.0.0.1:3642${unvisitedChunk}`),
      ),
    ).toBe(false);

    // Deployment B removed A's route chunk; this tab still has A's worker.
    old.network.mockResolvedValueOnce({
      ...assetResponse('Not found'),
      ok: false,
    });
    const missing = await old.dispatch(unvisitedChunk, 'script', {}, 'old-tab');
    expect(missing?.ok).toBe(false);
    const { router, location } = nextRouteRecovery();
    await expect(
      router.handleRouteInfoError(
        markAssetError(new Error(`Failed to load script: ${unvisitedChunk}`)),
        '/unvisited-route',
        { view: 'details' },
        target,
        { shallow: false },
      ),
    ).rejects.toMatchObject({ cancelled: true });
    expect(location.href).toBe(target);

    // The resulting full navigation obtains B's HTML, not an error page or A's cached HTML.
    old.network.mockResolvedValueOnce(
      assetResponse(
        '<script src="/_next/static/chunks/new-build-route.js"></script>',
      ),
    );
    expect(
      await (
        await old.dispatch(
          location.href,
          'document',
          { mode: 'navigate' },
          'old-tab',
        )
      )?.text(),
    ).toContain('new-build-route.js');
    expect(old.network).toHaveBeenLastCalledWith(
      expect.objectContaining({ destination: 'document' }),
      { cache: 'no-store' },
    );
  });

  it.each([
    [chunk, 'script'],
    ['/_next/static/chunks/00athqnxrws8j.css', 'style'],
  ])(
    'caches a Turbopack asset on its second fetch: %s',
    async (path, destination) => {
      const worker = workerHarness(null, 'build-A');
      expect(await (await worker.dispatch(path, destination))?.text()).toBe(
        'CURRENT_BUILD',
      );
      expect(await (await worker.dispatch(path, destination))?.text()).toBe(
        'CURRENT_BUILD',
      );
      expect(worker.network).toHaveBeenCalledTimes(1);
      expect([...worker.storage.keys()]).toContain('mekstation-static-build-A');
    },
  );

  it.each([null, '', 'undefined', 'null', 'development', '../odd/build', ' '])(
    'uses network-only chunks without a usable production build: %s',
    async (build) => {
      const worker = workerHarness('STALE', build);
      await worker.dispatch(chunk);
      await worker.dispatch(chunk);
      expect(worker.network).toHaveBeenCalledTimes(2);
      expect(worker.network).toHaveBeenCalledWith(expect.anything(), {
        cache: 'no-store',
      });
      expect(worker.caches.open).not.toHaveBeenCalled();
    },
  );

  it.each([
    '/_next/static/development/_buildManifest.js',
    '/_next/webpack-hmr',
  ])(
    'never caches an explicit development endpoint in production: %s',
    async (path) => {
      const worker = workerHarness(null, 'build-A');
      await worker.dispatch(path);
      expect(worker.network).toHaveBeenCalledWith(expect.anything(), {
        cache: 'no-store',
      });
      expect(worker.caches.open).not.toHaveBeenCalled();
    },
  );

  it('fetches a cache miss and preserves a failed network request', async () => {
    const worker = workerHarness(null, 'build-A');
    worker.network.mockRejectedValueOnce(new Error('CHUNK_GONE'));
    await expect(worker.dispatch(chunk)).rejects.toThrow('CHUNK_GONE');
    expect(worker.network).toHaveBeenCalledTimes(1);
  });

  it('returns unsuccessful HTTP responses without caching them', async () => {
    const worker = workerHarness(null, 'build-A');
    worker.network.mockResolvedValue({
      ...assetResponse('NOT_FOUND'),
      ok: false,
    });
    expect(await (await worker.dispatch(chunk))?.text()).toBe('NOT_FOUND');
    await worker.dispatch(chunk);
    expect(worker.network).toHaveBeenCalledTimes(2);
  });

  it('waits for an explicit update instead of skipping waiting on install', async () => {
    const worker = workerHarness(null, 'build-B');
    await worker.lifecycle('install');
    expect(worker.skipWaiting).not.toHaveBeenCalled();
    await worker.lifecycle('message', { type: 'SKIP_WAITING' });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('claims clients before cleanup and preserves old chunks until an old tab loads the new build', async () => {
    const old = workerHarness(null, 'build-A');
    await old.dispatch(chunk);
    old.storage.set('unrelated-app-cache', new Map());
    const next = workerHarness(null, 'build-B', old.storage, ['old-tab'], {
      reportedBuilds: { 'old-tab': 'build-A' },
    });
    let retainedAtClaim = false;
    next.claim.mockImplementation(async () => {
      retainedAtClaim = old.storage.has('mekstation-static-build-A');
    });
    await next.lifecycle('activate');
    expect(next.claim).toHaveBeenCalledTimes(1);
    expect(retainedAtClaim).toBe(true);
    expect(old.storage.has('mekstation-static-build-A')).toBe(true);
    const oldTabChunk = await next.dispatch(chunk, 'script', {}, 'old-tab');
    expect(await oldTabChunk?.text()).toBe('CURRENT_BUILD');
    expect(oldTabChunk?.cache).toBe('mekstation-static-build-A');
    expect(next.network).not.toHaveBeenCalled();
    await next.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-A' },
      'old-tab',
    );
    expect(old.storage.has('mekstation-static-build-A')).toBe(true);
    await next.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-B' },
      'old-tab',
    );
    expect(old.storage.has('mekstation-static-build-A')).toBe(false);
    expect(old.storage.has('unrelated-app-cache')).toBe(true);
    next.network.mockRejectedValueOnce(new Error('OLD_CHUNK_REMOVED'));
    await expect(next.dispatch(chunk)).rejects.toThrow('OLD_CHUNK_REMOVED');
  });

  it('keeps old caches until every live old tab has switched or closed', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(null, 'build-B', storage, ['one', 'two'], {
      reportedBuilds: { one: 'build-A', two: 'build-A' },
    });
    await next.lifecycle('activate');
    await next.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-B' },
      'one',
    );
    expect(storage.has('mekstation-static-build-A')).toBe(true);
    next.clients.splice(1, 1);
    await next.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-B' },
      'one',
    );
    expect(storage.has('mekstation-static-build-A')).toBe(false);
  });

  it('retires legacy and old-build caches on activation when no old clients remain', async () => {
    const storage: Storage = new Map([
      ['mekstation-v1', new Map()],
      ['mekstation-runtime-v1', new Map()],
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(null, 'build-B', storage);
    await next.lifecycle('activate');
    expect([...storage.keys()]).toEqual([]);
    await next.dispatch(chunk);
    expect([...storage.keys()]).toEqual(['mekstation-static-build-B']);
  });

  it('does not reuse old bytes for a new build even if a URL repeats', async () => {
    const old = workerHarness(null, 'build-A');
    old.network.mockResolvedValue(assetResponse('A'));
    await old.dispatch(chunk);
    const next = workerHarness(null, 'build-B', old.storage);
    next.network.mockResolvedValue(assetResponse('B'));
    expect(await (await next.dispatch(chunk))?.text()).toBe('B');
    expect(next.network).toHaveBeenCalledTimes(1);
  });

  it('preserves old tabs and their cached chunks after the browser restarts the worker', async () => {
    const old = workerHarness(null, 'build-A');
    await old.dispatch(chunk);
    const restarted = workerHarness(
      null,
      'build-B',
      old.storage,
      ['old-tab', 'new-tab'],
      { reportedBuilds: { 'old-tab': 'build-A' } },
    );
    await restarted.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-B' },
      'new-tab',
    );
    expect(old.storage.has('mekstation-static-build-A')).toBe(true);
    restarted.network.mockRejectedValueOnce(new Error('OLD_SERVER_CHUNK_GONE'));
    const oldTabChunk = await restarted.dispatch(
      chunk,
      'script',
      {},
      'old-tab',
    );
    expect(await oldTabChunk?.text()).toBe('CURRENT_BUILD');
    expect(oldTabChunk?.cache).toBe('mekstation-static-build-A');
  });

  it('retires old caches when a controlled window never reports its build', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(null, 'build-B', storage, ['silent', 'new-tab']);
    await next.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-B' },
      'new-tab',
    );
    expect(next.clients[0].postMessage).toHaveBeenCalledWith({
      type: 'REPORT_BUILD',
    });
    expect(next.reportWaits).toEqual([2_000]);
    expect(storage.has('mekstation-static-build-A')).toBe(false);
  });

  it('activates without waiting for build reports', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(
      null,
      'build-B',
      storage,
      ['old-tab', 'silent'],
      {
        reportedBuilds: { 'old-tab': 'build-A' },
        holdTimers: true,
      },
    );
    const settled = await settledOrWaiting(next.lifecycle('activate'));
    expect(settled).toBe('SETTLED');
    expect(next.reportWaits).toEqual([]);
    for (const client of next.clients)
      expect(client.postMessage).toHaveBeenCalledWith({ type: 'REPORT_BUILD' });
    expect(storage.has('mekstation-static-build-A')).toBe(true);
  });

  it('ends the report wait as soon as every asked tab has answered', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(
      null,
      'build-B',
      storage,
      ['old-tab', 'new-tab'],
      {
        reportedBuilds: { 'old-tab': 'build-A' },
        holdTimers: true,
      },
    );
    const settled = await settledOrWaiting(
      next.lifecycle(
        'message',
        { type: 'BUILD_READY', build: 'build-B' },
        'new-tab',
      ),
    );
    expect(settled).toBe('SETTLED');
    expect(storage.has('mekstation-static-build-A')).toBe(true);
  });

  it('retires old caches when an old-build tab closes during the report wait', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(
      null,
      'build-B',
      storage,
      ['old-tab', 'silent', 'new-tab'],
      {
        reportedBuilds: { 'old-tab': 'build-A' },
        closeAfterReport: ['old-tab'],
      },
    );
    await next.lifecycle(
      'message',
      { type: 'BUILD_READY', build: 'build-B' },
      'new-tab',
    );
    expect(next.reportWaits).toEqual([2_000]);
    expect(storage.has('mekstation-static-build-A')).toBe(false);
  });

  it('ends the report wait when an asked tab reports the current build', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(
      null,
      'build-B',
      storage,
      ['new-tab', 'other-new-tab'],
      {
        reportedBuilds: { 'other-new-tab': 'build-B' },
        holdTimers: true,
      },
    );
    const settled = await settledOrWaiting(
      next.lifecycle(
        'message',
        { type: 'BUILD_READY', build: 'build-B' },
        'new-tab',
      ),
    );
    expect(settled).toBe('SETTLED');
    expect(storage.has('mekstation-static-build-A')).toBe(false);
  });

  it('retires old caches on activation without a usable build id while a page is open', async () => {
    const storage: Storage = new Map([
      ['mekstation-static-build-A', new Map()],
    ]);
    const dev = workerHarness(null, 'development', storage, ['dev-tab'], {
      reportedBuilds: { 'dev-tab': 'development' },
      holdTimers: true,
    });
    await dev.lifecycle('install');
    const settled = await settledOrWaiting(dev.lifecycle('activate'));
    expect(settled).toBe('SETTLED');
    expect(dev.reportWaits).toEqual([]);
    expect([...storage.keys()]).toEqual(['mekstation-static-unversioned']);
  });

  it('does not recreate an old cache that a cleanup deleted during the lookup', async () => {
    const old = workerHarness(null, 'build-A');
    await old.dispatch(chunk);
    const next = workerHarness(null, 'build-B', old.storage, ['old-tab']);
    await next.lifecycle('activate');
    next.caches.keys.mockImplementationOnce(async () => {
      const names = [...old.storage.keys()];
      old.storage.delete('mekstation-static-build-A');
      return names;
    });
    const response = await next.dispatch(chunk, 'script', {}, 'old-tab');
    expect(await response?.text()).toBe('CURRENT_BUILD');
    expect(old.storage.has('mekstation-static-build-A')).toBe(false);
  });

  it("gives an old tab only an old build's copy, never another cache's", async () => {
    const url = `http://127.0.0.1:3642${chunk}`;
    const storage: Storage = new Map([
      ['unrelated-app-cache', new Map([[url, assetResponse('FOREIGN')]])],
      ['mekstation-static-build-A', new Map()],
    ]);
    const next = workerHarness(null, 'build-B', storage, ['old-tab']);
    await next.lifecycle('activate');
    const response = await next.dispatch(chunk, 'script', {}, 'old-tab');
    expect(await response?.text()).toBe('CURRENT_BUILD');
    expect(next.caches.match).toHaveBeenCalledWith(expect.anything(), {
      cacheName: 'mekstation-static-build-A',
    });
  });

  it('returns a first-load asset before its cache write finishes', async () => {
    let releasePut!: () => void;
    const worker = workerHarness(null, 'build-A', new Map(), [], {
      putGate: new Promise<void>((resolve) => (releasePut = resolve)),
    });
    const first = await Promise.race([
      worker.dispatch(chunk),
      new Promise<'HELD'>((resolve) => setTimeout(() => resolve('HELD'), 50)),
    ]);
    expect(first).not.toBe('HELD');
    expect(await (first as AssetResponse).text()).toBe('CURRENT_BUILD');
    expect(worker.kept).toHaveLength(1);
    releasePut();
    await Promise.all(worker.kept);
    const second = await worker.dispatch(chunk);
    expect(second?.cache).toBe('mekstation-static-build-A');
    expect(worker.network).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['/customizer', 'document', 'navigate'],
    ['/_next/data/build-B/customizer.json', '', 'cors'],
  ])(
    'gets new page data from the network after deployment: %s',
    async (path, destination, mode) => {
      const old = workerHarness(null, 'build-A');
      old.network.mockResolvedValue(
        assetResponse('<script src="old.js"></script>'),
      );
      await old.dispatch(path, destination, { mode });
      const next = workerHarness(null, 'build-B', old.storage);
      await next.lifecycle('activate');
      next.network.mockResolvedValue(
        assetResponse('<script src="new.js"></script>'),
      );
      expect(
        await (await next.dispatch(path, destination, { mode }))?.text(),
      ).toContain('new.js');
      expect(next.caches.open).not.toHaveBeenCalled();
      next.network.mockRejectedValueOnce(new Error('OFFLINE'));
      await expect(next.dispatch(path, destination, { mode })).rejects.toThrow(
        'OFFLINE',
      );
    },
  );
});
