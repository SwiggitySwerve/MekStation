import { expect, type Page } from '@playwright/test';

/** Default timeout for wait operations (in milliseconds) */
const DEFAULT_TIMEOUT = 10000;

/**
 * Wait for the page to be fully ready (hydrated and stable).
 *
 * @param page - Playwright Page object
 * @param timeout - Maximum time to wait in milliseconds (default: 10000)
 *
 * @example
 * ```typescript
 * await waitForPageReady(page);
 * await waitForPageReady(page, 15000); // with custom timeout
 * ```
 */
export async function waitForPageReady(
  page: Page,
  timeout = DEFAULT_TIMEOUT,
): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout });
  // Wait for React hydration
  await page.waitForTimeout(500);
}

export async function assertNoMekStationLoading(
  page: Page,
  timeout = DEFAULT_TIMEOUT,
): Promise<void> {
  await expect(
    page.getByText(/Loading MekStation/i).filter({ visible: true }),
  ).toHaveCount(0, { timeout });
}

/**
 * Waits for React hydration. A click on a React handler before hydration is a
 * silent no-op (e2e triage RC9). `__E2E_MODE__` is set by `_app.tsx`'s
 * post-hydration `exposeStoresForE2E()` effect, so it is a true
 * hydration-complete signal under NEXT_PUBLIC_E2E_MODE.
 */
export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as { __E2E_MODE__?: boolean }).__E2E_MODE__ === true,
    undefined,
    { timeout: 15_000 },
  );
}
