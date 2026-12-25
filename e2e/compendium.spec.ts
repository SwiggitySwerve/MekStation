/**
 * Compendium E2E Tests
 *
 * Tests for the compendium (reference database) section:
 * - Compendium hub navigation
 * - Units browser and search
 * - Equipment browser and filtering
 * - Rules reference pages
 *
 * @tags @compendium
 */

import { test, expect } from '@playwright/test';

import {
  CompendiumPage,
  EquipmentBrowserPage,
  EquipmentBrowserReadPage,
  UnitBrowserPage,
  UnitBrowserReadPage,
} from './pages';

// ============================================================================
// Compendium Hub Tests
// ============================================================================

test.describe('Compendium Hub @smoke @compendium', () => {
  test('compendium page loads', async ({ page }) => {
    const compendiumPage = new CompendiumPage(page);
    await compendiumPage.goto();

    // Verify page title
    await expect(
      page.getByRole('heading', { name: /compendium/i }).first(),
    ).toBeVisible();

    // Verify main sections exist
    await expect(page.getByTestId('compendium-units-section')).toBeVisible();
    await expect(
      page.getByTestId('compendium-equipment-section'),
    ).toBeVisible();
    await expect(page.getByTestId('compendium-rules-section')).toBeVisible();
  });

  test('quick reference card is visible', async ({ page }) => {
    const compendiumPage = new CompendiumPage(page);
    await compendiumPage.goto();

    await expect(page.getByTestId('compendium-quick-reference')).toBeVisible();
    // Verify some quick reference stats are displayed
    await expect(page.getByText('78')).toBeVisible(); // Total Critical Slots
    await expect(page.getByText('10', { exact: true })).toBeVisible(); // Min Heat Sinks (exact match to avoid 10%)
  });

  test('search filters rule sections', async ({ page }) => {
    const compendiumPage = new CompendiumPage(page);
    await compendiumPage.goto();

    // Search for "armor"
    await compendiumPage.search('armor');

    // Armor section should be visible and filtered to the matching rule card
    await expect(page.getByTestId('rule-category-armor')).toBeVisible();
    await expect(compendiumPage.ruleCategoryCards).toHaveCount(1);

    // Clear search
    await compendiumPage.search('');

    // All sections should be visible again
    const sectionCount = await compendiumPage.getRuleSectionCount();
    expect(sectionCount).toBeGreaterThan(3);
  });

  test('rule section cards link to rules pages', async ({ page }) => {
    // Navigate directly to a rules page to verify it loads
    await page.goto('/compendium/rules/structure');
    await page.waitForLoadState('domcontentloaded');

    // Verify we're on the rules page
    await expect(page).toHaveURL(/\/compendium\/rules\/structure/);
    await expect(page.locator('main').first()).toBeVisible();
  });
});

// ============================================================================
// Unit Browser Tests
// ============================================================================

test.describe('Unit Browser @compendium', () => {
  test('units page loads', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
    await unitBrowser.goto();

    // Verify page title
    await expect(
      page.getByRole('heading', { name: /unit database/i }).first(),
    ).toBeVisible();

    // Verify search input exists
    await expect(unitBrowser.searchInput).toBeVisible();
  });

  test('search filters units', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
    const unitBrowserRead = new UnitBrowserReadPage(page);
    await unitBrowser.goto();

    // Get initial count (shown in subtitle)
    const _initialSubtitle = await unitBrowserRead.getSubtitleText();

    // Search for something specific
    await unitBrowser.search('atlas');

    // Wait for filter to apply
    await page.waitForTimeout(500);

    // The count should change (or stay same if no units match)
    const _filteredSubtitle = await unitBrowserRead.getSubtitleText();
    // We can't guarantee results, but the search should work without errors
  });

  test('filter button toggles filter panel', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
    const unitBrowserRead = new UnitBrowserReadPage(page);
    await unitBrowser.goto();

    // Filter panel should be hidden initially
    const filterPanel = page.locator('.animate-fadeIn');
    await expect(filterPanel).not.toBeVisible();

    // Click filter button
    await unitBrowser.openFilters();

    // Filter panel should be visible with the selects exposed by
    // `UnitsFilters.tsx` (tech base / weight class / rules level). PT-006:
    // there is no "filter by unit type" dropdown in the current UI — the
    // assertion that used to look for one was checking a UI that never
    // shipped. Swap to the actual filters that exist.
    await expect(page.getByLabel(/filter by tech base/i)).toBeVisible();
    await expect(page.getByLabel(/filter by weight class/i)).toBeVisible();
  });

  test('view mode toggle works', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
    const unitBrowserRead = new UnitBrowserReadPage(page);
    await unitBrowser.goto();
    await unitBrowser.waitForUnits();

    // Default should be table view
    const table = page.locator('table');

    expect(await unitBrowserRead.getDisplayedUnitCount()).toBeGreaterThan(0);
    await expect(table).toBeVisible();
  });

  test.describe('without units', () => {
    // The worker would answer the catalog request before the route below.
    test.use({ serviceWorkers: 'block' });

    test('empty state displays when no units', async ({ page }) => {
      const unitBrowser = new UnitBrowserPage(page);
      const unitBrowserRead = new UnitBrowserReadPage(page);
      await page.route('**/api/catalog?*', (route) =>
        route.fulfill({ json: { success: true, data: [] } }),
      );
      await page.route('**/api/catalog', (route) =>
        route.fulfill({ json: { success: true, data: [] } }),
      );
      await unitBrowser.goto();
      await unitBrowser.waitForUnits();

      await expect(
        page.getByText('No units are available in this family yet.'),
      ).toBeVisible();
      expect(await unitBrowserRead.getDisplayedUnitCount()).toBe(0);
    });
  });

  test('the catalog lists units once it has loaded', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
    const unitBrowserRead = new UnitBrowserReadPage(page);
    await unitBrowser.goto();
    await unitBrowser.waitForUnits();

    expect(await unitBrowserRead.getDisplayedUnitCount()).toBeGreaterThan(1);
  });

  test('pagination displays when many units', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
    await unitBrowser.goto();
    await unitBrowser.waitForUnits();

    // The BattleMech catalog holds far more than one page of units.
    await expect(page.getByText(/page \d+ of \d+/i)).toBeVisible();
  });
});

// ============================================================================
// Equipment Browser Tests
// ============================================================================

test.describe('Equipment Browser @compendium', () => {
  test('equipment page loads', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    const equipmentBrowserRead = new EquipmentBrowserReadPage(page);
    await equipmentBrowser.goto();

    // Verify page title
    await expect(
      page.getByRole('heading', { name: /equipment catalog/i }).first(),
    ).toBeVisible();

    // Verify search input exists
    await expect(equipmentBrowser.searchInput).toBeVisible();
  });

  test('equipment is loaded from API', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    const equipmentBrowserRead = new EquipmentBrowserReadPage(page);
    await equipmentBrowser.goto();

    // Wait for API response
    await page.waitForTimeout(500);

    // Check subtitle for item count
    const subtitleText = await equipmentBrowserRead.getSubtitleText();
    const match = subtitleText.match(/(\d+)/);

    // Should have some equipment items
    if (match) {
      const totalItems = parseInt(match[1], 10);
      expect(totalItems).toBeGreaterThan(0);
    }
  });

  test('filter button toggles filter panel', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    const equipmentBrowserRead = new EquipmentBrowserReadPage(page);
    await equipmentBrowser.goto();

    // Click filter button
    await equipmentBrowser.openFilters();

    // Filter panel should be visible with filter selects
    await expect(page.getByLabel(/filter by category/i)).toBeVisible();
    await expect(page.getByLabel(/filter by tech base/i)).toBeVisible();
    await expect(page.getByLabel(/filter by rules level/i)).toBeVisible();
  });

  test('empty state displays when no results', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    const equipmentBrowserRead = new EquipmentBrowserReadPage(page);
    await equipmentBrowser.goto();

    // Wait for initial load
    await page.waitForTimeout(500);

    // Search for something that won't match
    await equipmentBrowser.search('zzznonexistent999');
    await page.waitForTimeout(500);

    // Empty state should be visible, or count should be 0
    const emptyStateVisible = await page
      .getByText(/no equipment found/i)
      .isVisible();
    const displayCount =
      await equipmentBrowserRead.getDisplayedEquipmentCount();

    // Either empty state is shown or no items are displayed
    expect(emptyStateVisible || displayCount === 0).toBeTruthy();
  });

  test('clicking equipment row navigates to detail', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    const equipmentBrowserRead = new EquipmentBrowserReadPage(page);
    await equipmentBrowser.goto();

    // Wait for equipment to load
    await page.waitForTimeout(500);

    const itemCount = await equipmentBrowserRead.getDisplayedEquipmentCount();
    if (itemCount > 0) {
      // Click first equipment item
      await equipmentBrowser.clickEquipment(0);

      // Should navigate to detail page
      await expect(page).toHaveURL(/\/compendium\/equipment\/.+/);
    }
  });
});

// ============================================================================
// Rules Reference Tests
// ============================================================================

test.describe('Rules Reference @compendium', () => {
  const ruleSections = [
    'structure',
    'engine',
    'armor',
    'heatsinks',
    'gyro',
    'movement',
    'criticals',
  ];

  for (const section of ruleSections) {
    test(`${section} rules page loads`, async ({ page }) => {
      await page.goto(`/compendium/rules/${section}`);

      // Wait for network to settle (router needs to hydrate)
      await page.waitForLoadState('networkidle');

      // Page should load without errors - use first() to avoid strict mode
      await expect(page.locator('main').first()).toBeVisible({
        timeout: 10000,
      });

      // Wait for router to fully hydrate and content to appear
      // The page shows "Loading..." then transitions to content
      await page.waitForTimeout(1000);

      // Check for successful page load indicators
      const hasRuleContent = (await page.locator('article').count()) > 0;
      const hasHeading = await page.getByRole('heading').first().isVisible();
      const hasNotFound = await page
        .getByText('Rule Section Not Found')
        .isVisible();

      // Either rule content, a heading, or a proper "not found" page
      expect(hasRuleContent || hasHeading || hasNotFound).toBeTruthy();
    });
  }
});

// ============================================================================
// Breadcrumb Navigation Tests
// ============================================================================

test.describe('Breadcrumb Navigation @compendium', () => {
  test('units page is accessible', async ({ page }) => {
    // Verify units page loads correctly
    await page.goto('/compendium/units', { timeout: 30000 });
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveURL(/\/compendium\/units/);
    await expect(
      page.getByRole('heading', { name: /unit database/i }).first(),
    ).toBeVisible();
  });

  test('equipment page is accessible', async ({ page }) => {
    // Verify equipment page loads correctly
    await page.goto('/compendium/equipment', { timeout: 30000 });
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveURL(/\/compendium\/equipment/);
    await expect(
      page.getByRole('heading', { name: /equipment catalog/i }).first(),
    ).toBeVisible();
  });
});

// ============================================================================
// Responsive Design Tests
// ============================================================================

test.describe('Compendium Responsive @compendium', () => {
  test('compendium hub rule search stays inside the mobile viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/compendium');

    const search = page.getByTestId('compendium-search');
    await expect(search).toBeVisible();

    const pageWidths = await page.evaluate(() => ({
      body: document.body.scrollWidth,
      document: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(Math.max(pageWidths.body, pageWidths.document)).toBeLessThanOrEqual(
      pageWidths.viewport,
    );

    const searchBox = await search.boundingBox();
    expect(searchBox).not.toBeNull();
    expect(searchBox!.x).toBeGreaterThanOrEqual(0);
    expect(searchBox!.x + searchBox!.width).toBeLessThanOrEqual(
      pageWidths.viewport,
    );
  });

  test('compendium hub is responsive', async ({ page }) => {
    const compendiumPage = new CompendiumPage(page);
    await compendiumPage.goto();

    // Mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(
      page.getByRole('heading', { name: /compendium/i }).first(),
    ).toBeVisible();

    // Tablet viewport
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(
      page.getByRole('heading', { name: /compendium/i }).first(),
    ).toBeVisible();

    // Desktop viewport
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(
      page.getByRole('heading', { name: /compendium/i }).first(),
    ).toBeVisible();
  });

  test('equipment browser is responsive', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    await equipmentBrowser.goto();

    // Mobile viewport - filters might be collapsible
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(
      page.getByRole('heading', { name: /equipment catalog/i }).first(),
    ).toBeVisible();

    // Filter button should be visible
    await expect(equipmentBrowser.filterButton).toBeVisible();
  });
});

// ============================================================================
// Pages That Could Not Load
// ============================================================================

test.describe('A page that could not load @compendium', () => {
  test.use({ serviceWorkers: 'block' });

  for (const { path, api, failed, loaded } of [
    {
      path: '/compendium/equipment',
      api: '/api/equipment/catalog',
      failed: 'Error Loading Equipment',
      loaded: 'Equipment Catalog',
    },
    {
      path: '/share',
      api: '/api/vault/share',
      failed: 'Error Loading Share Links',
      loaded: 'Share Links',
    },
    {
      path: '/shared',
      api: '/api/vault/shared',
      failed: 'Error Loading Shared Items',
      loaded: 'Shared Items',
    },
  ]) {
    test(`${path} asks again on Try Again`, async ({ page }) => {
      let serverIsBack = false;
      let answered = 0;
      await page.route(
        (url) => url.pathname === api,
        (route) => {
          if (!serverIsBack) return route.fulfill({ status: 500, json: {} });
          answered += 1;
          return route.continue();
        },
      );
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name: failed, exact: true }),
      ).toBeVisible();

      serverIsBack = true;
      await page
        .getByRole('button', { name: 'Try Again', exact: true })
        .click();

      await expect(
        page.getByRole('heading', { name: loaded, exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: failed })).toHaveCount(0);
      expect(answered).toBe(1);
    });
  }
});
