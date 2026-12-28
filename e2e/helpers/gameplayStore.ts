import type { Page } from '@playwright/test';

/** Wait until the page exposes the gameplay store. */
export async function waitForStoreReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => window.__ZUSTAND_STORES__?.gameplay !== undefined,
    undefined,
    { timeout: 10000 },
  );
}
