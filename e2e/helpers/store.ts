import type { Page } from '@playwright/test';

/**
 * Read one snapshot of the store published under `storeName` on
 * `window.__ZUSTAND_STORES__`. Waits up to 10 s for the document to publish its
 * store map, which happens after the page's E2E import completes; throws when
 * the map has no such store.
 */
export async function getStoreState<T>(
  page: Page,
  storeName: string,
): Promise<T> {
  await page.waitForFunction(
    () => typeof window.__ZUSTAND_STORES__ !== 'undefined',
    undefined,
    { timeout: 10_000 },
  );
  return (await page.evaluate((name) => {
    const stores = window.__ZUSTAND_STORES__;
    const store = stores?.[name as keyof typeof stores];
    if (!store) {
      throw new Error(`Store "${name}" not found in window.__ZUSTAND_STORES__`);
    }
    return (store as { getState: () => unknown }).getState();
  }, storeName)) as T;
}
