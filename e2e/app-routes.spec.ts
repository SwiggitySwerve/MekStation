import { test, expect } from '@playwright/test';

test.describe('Application Routes', () => {
  test('should not have broken images', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Check all images loaded properly
    const images = page.locator('img');
    const imageCount = await images.count();

    for (let i = 0; i < imageCount; i++) {
      const img = images.nth(i);
      const naturalWidth = await img.evaluate(
        (el: HTMLImageElement) => el.naturalWidth,
      );
      // naturalWidth > 0 means image loaded successfully
      expect(naturalWidth).toBeGreaterThan(0);
    }
  });

  test('should have no accessibility violations on critical elements', async ({
    page,
  }) => {
    await page.goto('/');

    // Check that interactive elements have accessible names
    const buttons = page.locator('button');
    const buttonCount = await buttons.count();

    for (let i = 0; i < Math.min(buttonCount, 10); i++) {
      const button = buttons.nth(i);
      if (await button.isVisible()) {
        const accessibleName =
          (await button.getAttribute('aria-label')) ||
          (await button.textContent());
        expect(accessibleName?.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

test.describe('Network Requests', () => {
  test('should not have failed network requests', async ({ page }) => {
    const failedRequests: string[] = [];

    page.on('requestfailed', (request) => {
      // Ignore certain expected failures
      const url = request.url();
      // Aborted requests are not real failures — they're in-flight requests
      // cut off when the page navigates / `networkidle` fires. PT-005:
      // once HMR connects properly, `networkidle` resolves faster and the
      // app's background data fetches (`/api/catalog`, equipment JSONs)
      // can be aborted before they complete. They are not network failures
      // — the resources are fetched and used on later navigation. The test
      // genuinely cares about ERR_FAILED / ERR_CONNECTION_REFUSED / 4xx-on-
      // critical-resource, not ERR_ABORTED.
      const errorText = request.failure()?.errorText ?? '';
      if (errorText.includes('ERR_ABORTED')) return;
      if (!url.includes('favicon') && !url.includes('analytics')) {
        failedRequests.push(url);
      }
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Should have no failed requests
    expect(failedRequests).toHaveLength(0);
  });

  test('should load critical resources quickly', async ({ page }) => {
    // Warm the dev server route before timing. The scenario is page resource
    // responsiveness, not the first Next.js cold compile in a fresh test worker.
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    const startTime = Date.now();

    await page.reload();
    await page.waitForLoadState('domcontentloaded');

    const loadTime = Date.now() - startTime;

    // Page should load within 5 seconds once the route has compiled.
    expect(loadTime).toBeLessThan(5000);
  });
});
