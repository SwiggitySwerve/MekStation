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
} from './pages/compendium.page';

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
    await unitBrowser.goto();
    await unitBrowser.waitForUnits();
    await unitBrowser.search('atlas');

    const rows = page.locator('table tbody tr');
    await expect(rows.filter({ hasNotText: /atlas/i })).toHaveCount(0);
    await expect(rows.first()).toBeVisible();
  });

  test('filter button toggles filter panel', async ({ page }) => {
    const unitBrowser = new UnitBrowserPage(page);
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
    // The table is the default view.
    await expect(page.locator('table')).toBeVisible();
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

    await expect
      .poll(async () =>
        Number.parseInt(
          (await equipmentBrowserRead.getSubtitleText()).match(/\d+/)?.[0] ??
            '0',
          10,
        ),
      )
      .toBeGreaterThan(0);
  });

  test('filter button toggles filter panel', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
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
    await equipmentBrowser.goto();

    await equipmentBrowser.search('zzznonexistent999');
    await expect(page.getByText(/no equipment found/i)).toBeVisible();
  });

  test('clicking equipment row navigates to detail', async ({ page }) => {
    const equipmentBrowser = new EquipmentBrowserPage(page);
    await equipmentBrowser.goto();

    await equipmentBrowser.clickEquipment(0);
    await expect(page).toHaveURL(/\/compendium\/equipment\/.+/);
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
      await expect(page.locator('article').first()).toBeVisible();
      await expect(page.getByText('Rule Section Not Found')).toHaveCount(0);
    });
  }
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
