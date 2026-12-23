/** @spec openspec/specs/mm-data-asset-integration/spec.md */
const cacheNames = new WeakMap<ServiceWorker, Promise<string | null>>();

/** Older workers do not understand this request. Never wait for them indefinitely. */
function currentCache(
  worker: ServiceWorker,
  build: string,
): Promise<string | null> {
  const existing = cacheNames.get(worker);
  if (existing) return existing;
  const pending = new Promise<string | null>((resolve) => {
    const channel = new MessageChannel();
    const done = (value: unknown) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(typeof value === 'string' && value.length > 0 ? value : null);
    };
    const timer = setTimeout(() => done(null), 1500);
    channel.port1.onmessage = (event) => done(event.data);
    try {
      worker.postMessage({ type: 'RECORD_SHEET_CACHE', build }, [
        channel.port2,
      ]);
    } catch {
      done(null);
    }
  });
  cacheNames.set(worker, pending);
  // A worker may be starting up. A timeout must not outlive this attempt.
  void pending.then((name) => {
    if (!name) cacheNames.delete(worker);
  });
  return pending;
}

/**
 * A browser can reject fetch before dispatch to the worker. In that case
 * only consider the running build's bundled sheet SVGs.
 * An absent pattern stays absent, so the player gets a choice of recovery.
 */
export async function offlineSheetLookup(
  path: string,
): Promise<Response | undefined> {
  if (typeof window === 'undefined' || typeof MessageChannel === 'undefined')
    return;
  try {
    const worker = navigator.serviceWorker?.controller;
    const build = window.__NEXT_DATA__?.buildId;
    if (!worker || !build) return;
    const url = new URL(path, window.location.href);
    if (
      url.origin !== window.location.origin ||
      !url.pathname.startsWith('/record-sheets/') ||
      !url.pathname.endsWith('.svg')
    )
      return;
    const cacheName = await currentCache(worker, build);
    if (!cacheName || navigator.serviceWorker.controller !== worker)
      return undefined;
    const match = await window.caches.match(url.href, { cacheName });
    if (navigator.serviceWorker.controller === worker) return match;
  } catch {
    // Cache storage may be disabled. Preserve the original network error.
    return undefined;
  }
  return undefined;
}
