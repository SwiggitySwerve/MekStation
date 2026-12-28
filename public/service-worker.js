const requestedBuild = new URL(self.location.href).searchParams.get('build');
const BUILD_ID =
  requestedBuild &&
  !['development', 'undefined', 'null'].includes(requestedBuild) &&
  /^[a-z0-9_-]{1,128}$/i.test(requestedBuild)
    ? requestedBuild
    : null;
const CACHE_NAME = `mekstation-static-${BUILD_ID ?? 'unversioned'}`;
const RUNTIME_CACHE = `mekstation-runtime-${BUILD_ID ?? 'unversioned'}`;
// A claimed page can still be running the previous build until it reloads.
const retiringClients = new Set();
const readyClients = new Set();
const oldBuildClients = new Set();
// Tabs from before build reporting never answer; they must not keep old caches.
const BUILD_REPORT_WAIT_MS = 2_000;
const reportWaits = new Set();

/** Resolves once every listed client has reported a build, or after the wait. */
function waitForReports(ids) {
  return new Promise((resolve) => {
    const wait = { ids: new Set(ids) };
    const timer = setTimeout(() => wait.done(), BUILD_REPORT_WAIT_MS);
    wait.done = () => {
      clearTimeout(timer);
      reportWaits.delete(wait);
      resolve();
    };
    reportWaits.add(wait);
  });
}

function noteReport(id) {
  for (const wait of reportWaits) {
    wait.ids.delete(id);
    if (wait.ids.size === 0) wait.done();
  }
}

// What a page navigation gets when the app's server cannot be reached.
const OFFLINE_PAGE = '/offline.html';

const STATIC_ASSETS = [
  '/manifest.json',
  OFFLINE_PAGE,
  '/icons/icon.svg',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
];

self.addEventListener('install', (event) => {
  // A worker fetch dispatch can lose pagehide keepalive writes when Chromium
  // replaces the document. Static routes bypass that dispatch for API writes.
  // Browsers without addRoutes retain the existing fetch/cache behavior.
  if (typeof event.addRoutes === 'function') {
    event.addRoutes([
      {
        condition: {
          or: ['PUT', 'POST', 'PATCH', 'DELETE'].map((requestMethod) => ({
            urlPattern: '/api/*',
            requestMethod,
          })),
        },
        source: 'network',
      },
    ]);
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    }),
  );
  // Existing tabs keep their worker until a new page or explicit update is ready.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      clients.forEach((client) => retiringClients.add(client.id));
      await self.clients.claim();
      // Fetches wait while the worker is activating, so never wait for answers
      // here. Each BUILD_READY answer runs the cleanup itself.
      await cleanOldCaches({ waitForAnswers: false });
    })(),
  );
});

async function cleanOldCaches({ waitForAnswers }) {
  let clients = await self.clients.matchAll({ type: 'window' });
  // Unknown clients may still run an older build, including after worker restart.
  const unreported = clients.filter(
    (client) => !readyClients.has(client.id) && !oldBuildClients.has(client.id),
  );
  // Without a build id no page can confirm, and old caches are never read.
  if (BUILD_ID && unreported.length > 0) {
    unreported.forEach((client) =>
      client.postMessage({ type: 'REPORT_BUILD' }),
    );
    if (!waitForAnswers) return;
    await waitForReports(unreported.map((client) => client.id));
    clients = await self.clients.matchAll({ type: 'window' });
  }
  const liveIds = new Set(clients.map((client) => client.id));
  for (const ids of [retiringClients, oldBuildClients]) {
    for (const id of ids) {
      if (!liveIds.has(id)) ids.delete(id);
    }
  }
  if (clients.some((client) => oldBuildClients.has(client.id))) return;
  const names = await caches.keys();
  await Promise.all(
    names
      .filter(
        (name) =>
          name.startsWith('mekstation-') &&
          name !== CACHE_NAME &&
          name !== RUNTIME_CACHE,
      )
      .map((name) => caches.delete(name)),
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET') {
    return;
  }

  if (url.origin !== location.origin) {
    return;
  }

  // API responses are user data (campaigns, units, sessions) and the app keeps
  // its own local copies, so they never go into or come out of a worker cache.
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Development chunks reuse URLs across builds; cached bytes can mix builds.
  const isNextAsset =
    url.pathname.startsWith('/_next/static/') &&
    /\.(?:js|css)$/i.test(url.pathname);
  if (
    (isNextAsset && !BUILD_ID) ||
    url.pathname.startsWith('/_next/static/development/') ||
    url.pathname === '/_next/webpack-hmr'
  ) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
    return;
  }

  // Never recover HTML or Next page data that can reference a retired build.
  if (
    request.destination === 'document' ||
    url.pathname.startsWith('/_next/data/') ||
    /\.html$/i.test(url.pathname)
  ) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (isNextAsset) {
    event.respondWith(cacheFirst(event, request, event.clientId));
    return;
  }

  if (
    request.destination === 'image' ||
    request.destination === 'font' ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/') ||
    (isMiniature(url.pathname) && url.searchParams.has('v'))
  ) {
    event.respondWith(cacheFirst(event, request));
    return;
  }

  if (request.destination === 'script' || request.destination === 'style') {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  event.respondWith(networkFirst(request));
});

/**
 * Page navigation: the network's answer, server error responses included, and
 * never a stored app page (it can reference a retired build). When the request
 * itself fails, the precached offline page; the network error if that is not
 * cached.
 */
async function navigationResponse(request) {
  try {
    return await fetch(request, { cache: 'no-store' });
  } catch (error) {
    const offline = await caches.match(OFFLINE_PAGE, { cacheName: CACHE_NAME });
    if (offline) return offline;
    throw error;
  }
}

async function matchOldAsset(request) {
  const names = await caches.keys();
  for (const name of names) {
    if (
      !name.startsWith('mekstation-') ||
      name === CACHE_NAME ||
      name === RUNTIME_CACHE
    )
      continue;
    // caches.open would recreate a cache that a cleanup just deleted.
    const response = await caches.match(request, { cacheName: name });
    if (response) return response;
  }
}

function isMiniature(pathname) {
  return /^\/miniature(s|-mounts)\//.test(pathname);
}

function mayStore(response) {
  return (
    response.ok &&
    !/(?:^|,)\s*no-store\s*(?:,|$)/i.test(
      response.headers?.get('Cache-Control') ?? '',
    )
  );
}

async function cacheFirst(event, request, clientId) {
  if (retiringClients.has(clientId)) {
    const oldResponse = await matchOldAsset(request);
    if (oldResponse) return oldResponse;
  }
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  // A restarted worker has no in-memory build report for already-open tabs.
  // Try the network first for unknown clients, but preserve their cached chunks
  // if deployment removed them. Confirmed new pages never use this fallback.
  const canUseOldCache = clientId && !readyClients.has(clientId);
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const oldResponse = canUseOldCache && (await matchOldAsset(request));
    if (oldResponse) return oldResponse;
    throw error;
  }
  if (!response.ok && canUseOldCache) {
    const oldResponse = await matchOldAsset(request);
    if (oldResponse) return oldResponse;
  }
  if (mayStore(response)) {
    event.waitUntil(cache.put(request, response.clone()));
  }
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);

  try {
    const response = await fetch(request);

    if (mayStore(response)) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);

    if (cached) {
      return cached;
    }

    throw error;
  }
}

/**
 * Stale While Revalidate Strategy
 * Returns cached version immediately, updates cache in background
 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request)
    .then((response) => {
      if (mayStore(response)) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch((error) => {
      if (cached) {
        return cached;
      }
      throw error;
    });

  return cached || fetchPromise;
}

async function forgetMiniatures() {
  for (const name of await caches.keys()) {
    if (!name.startsWith('mekstation-')) continue;
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (isMiniature(new URL(request.url).pathname))
        await cache.delete(request);
    }
  }
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'REMOVE_MINIATURES')
    event.waitUntil(forgetMiniatures());
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }

  if (BUILD_ID && event.data?.type === 'BUILD_READY' && event.source?.id) {
    if (event.data.build === BUILD_ID) {
      readyClients.add(event.source.id);
      retiringClients.delete(event.source.id);
      oldBuildClients.delete(event.source.id);
      noteReport(event.source.id);
      event.waitUntil(cleanOldCaches({ waitForAnswers: true }));
    } else {
      oldBuildClients.add(event.source.id);
      noteReport(event.source.id);
    }
  }

  // A disconnected page can still read its local SVGs in browsers that
  // reject fetch before dispatching a worker fetch event. The worker owns
  // cache names. Never direct an old page to a different build's artwork.
  if (event.data?.type === 'RECORD_SHEET_CACHE') {
    event.ports?.[0]?.postMessage(
      BUILD_ID && event.data.build === BUILD_ID ? RUNTIME_CACHE : null,
    );
  }

  if (event.data && event.data.type === 'CACHE_URLS') {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) => {
        return cache.addAll(event.data.urls);
      }),
    );
  }
});
