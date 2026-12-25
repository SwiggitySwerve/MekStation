/**
 * What this page keeps in browser storage, or why it could not be read. The
 * event logs of waiting battles are in it as plain lists, which every version
 * of the app reads.
 */
export async function readBrowserData(): Promise<string> {
  const [
    { captureBrowserStores, serializeBrowserSnapshot },
    { withPlainLogs },
  ] = await Promise.all([
    import('@/services/persistence/cutover/browser'),
    import('@/lib/campaign/persistence/waitingLogs'),
  ]);
  const captured = await captureBrowserStores(
    { localStorage: window.localStorage, indexedDB: window.indexedDB },
    { storedText: withPlainLogs },
  );
  if (captured.ok) return serializeBrowserSnapshot(captured.snapshot);
  const [first] = captured.refusals;
  throw new Error(
    `Nothing was saved, because ${first.location} could not be read: ${first.detail}`,
  );
}
