/**
 * Wait/Assertion Utilities for E2E Tests
 *
 * Provides reusable wait and assertion helpers for Playwright tests.
 */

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
  await expect(async () => {
    const loadingText = page.getByText(/Loading MekStation/i);
    const count = await loadingText.count();
    let visibleCount = 0;
    for (let index = 0; index < count; index += 1) {
      if (await loadingText.nth(index).isVisible()) {
        visibleCount += 1;
      }
    }
    expect(visibleCount).toBe(0);
  }).toPass({ timeout });
}
