/** What this page keeps in browser storage, or why it could not be read. */
export async function readBrowserData(): Promise<string> {
  const { captureBrowserStores, serializeBrowserSnapshot } =
    await import('@/services/persistence/cutover/browser');
  const captured = await captureBrowserStores({
    localStorage: window.localStorage,
    indexedDB: window.indexedDB,
  });
  if (captured.ok) return serializeBrowserSnapshot(captured.snapshot);
  const [first] = captured.refusals;
  throw new Error(
    `Nothing was saved, because ${first.location} could not be read: ${first.detail}`,
  );
}
