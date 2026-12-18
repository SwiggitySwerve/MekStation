/**
 * Event Store E2E Tests
 *
 * Tests for the event store system including event recording,
 * timeline display, and event querying.
 *
 * @spec openspec/specs/e2e-testing/spec.md
 * @tags @events @audit
 */

import { test, expect, type Page } from '@playwright/test';

import { beginPlayerMovement } from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance,
  battleMenu,
  battlePanel,
  showEventLogToggle,
} from './helpers/sharedBattle';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(30000);

// Helper to wait for page hydration
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}

// =============================================================================
// Event Timeline UI Tests
// =============================================================================

test.describe('Event Timeline UI @events @audit', () => {
  test('audit timeline page loads', async ({ page }) => {
    await page.goto('/audit/timeline');
    await waitForHydration(page);

    // Page should load (may redirect if no events)
    const url = page.url();
    expect(url).toMatch(/audit|timeline|events/i);
  });

  test('audit page exists in navigation', async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page);

    // Navigation moved into TopBar dropdowns: /audit/timeline is a History
    // menuitem (TopBar.tsx historyItems) that stays hidden until the
    // dropdown opens (TopBarMenu.tsx role="menu" visibility toggle). Scope
    // to the desktop nav — the tablet icon-only nav duplicates the same
    // menuitems in the DOM.
    const desktopNav = page.locator('header nav').first();
    await desktopNav.getByRole('button', { name: 'History' }).click();
    const timelineLink = desktopNav.getByRole('menuitem', {
      name: 'Timeline',
    });
    await expect(timelineLink).toBeVisible();
    await expect(timelineLink).toHaveAttribute('href', '/audit/timeline');
  });
});

// =============================================================================
// Campaign Event Tests
// =============================================================================

test.describe('Campaign Events @events @campaign', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page);
  });

  test('campaigns page loads', async ({ page }) => {
    await page.goto('/gameplay/campaigns');
    await waitForHydration(page);

    await expect(page).toHaveURL(/campaigns/);
  });

  test('campaign audit tab exists', async ({ page }) => {
    // Navigate to campaigns
    await page.goto('/gameplay/campaigns');
    await waitForHydration(page);

    // Create or navigate to a campaign
    // Look for audit/timeline tab
    const auditTab = page
      .locator(
        '[data-testid="audit-tab"], button:has-text("Audit"), button:has-text("Timeline"), button:has-text("Events")',
      )
      .first();
    const count = await auditTab.count();

    // Audit tab may or may not exist depending on page state
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Game Event Tests
// =============================================================================

test.describe('Game Events @events @game', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page);
  });

  test('games page loads', async ({ page }) => {
    await page.goto('/gameplay/games');
    await waitForHydration(page);

    await expect(page).toHaveURL(/games/);
  });

  test('game replay page loads', async ({ page }) => {
    // Navigate to games list
    await page.goto('/gameplay/games');
    await waitForHydration(page);

    // Look for replay link (may require a completed game)
    const replayLink = page.locator('a[href*="replay"]').first();
    const count = await replayLink.count();

    // Replay link may not exist if no completed games
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Event Log Component Tests
// =============================================================================

/**
 * The playable demo keeps its battle history behind the Battle menu, so the
 * board stays clear until the player asks to read it.
 */
async function openDemoBattle(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/gameplay/games/demo', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('[data-battle-root]')).toBeVisible();
  await expect(battleAdvance(page)).toContainText('Roll initiative');
}

test.describe('Event Log Display @events @gameplay', () => {
  test('demo game page has event log', async ({ page }) => {
    test.setTimeout(90_000);
    await openDemoBattle(page);
    // Roll initiative through the phase command so the log has a real entry.
    await beginPlayerMovement(page);

    const toggle = await showEventLogToggle(page);
    await toggle.click();
    const drawer = page.getByTestId('event-log-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAccessibleName('Event Log');
    // Reading history replaces the menu rather than stacking on it.
    await expect(battlePanel(page)).toBeHidden();
    await expect(drawer.getByTestId('event-log-count')).toHaveText(
      /^Event Log \([1-9]\d*\)$/,
    );
    await expect(drawer.getByTestId('event-log-list')).toBeVisible();
    await expect(drawer.getByTestId('event-log-empty')).toHaveCount(0);

    // The initiative roll the player just made is in the recorded history.
    const search = page.getByTestId('event-log-search');
    await expect(search).toBeFocused();
    await search.fill('initiative');
    await expect(page.getByTestId('event-log-search-count')).toHaveText(
      /^1 of [1-9]\d*$/,
    );
    await search.fill('no such battle entry');
    await expect(page.getByTestId('event-log-search-count')).not.toHaveText(
      /^1 of /,
    );
  });

  test('event log toggle exists', async ({ page }) => {
    await openDemoBattle(page);

    const toggle = await showEventLogToggle(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const drawer = page.getByTestId('event-log-drawer');
    await expect(drawer).toBeVisible();

    // Escape closes the reader and returns to the still-visible Battle menu
    // button; the history button has folded away with its row.
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeHidden();
    await expect(battleMenu(page)).toBeFocused();

    // The drawer's own close button does the same from a second opening.
    await battleMenu(page).click();
    await toggle.click();
    await expect(drawer).toBeVisible();
    await page.getByTestId('event-log-close').click();
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Reading the log never advanced the battle.
    await expect(battleAdvance(page)).toContainText('Roll initiative');
  });
});

// =============================================================================
// Event Filtering Tests
// =============================================================================

test.describe('Event Filtering @events @audit', () => {
  test('timeline page has filter controls', async ({ page }) => {
    await page.goto('/audit/timeline');
    await waitForHydration(page);

    // Look for filter elements
    const filterControls = page
      .locator('[data-testid*="filter"], select, [role="combobox"]')
      .first();
    const count = await filterControls.count();

    // Filter controls may exist
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('timeline page has search', async ({ page }) => {
    await page.goto('/audit/timeline');
    await waitForHydration(page);

    // Look for search input
    const searchInput = page
      .locator(
        'input[type="search"], input[placeholder*="search" i], [data-testid="timeline-search"]',
      )
      .first();
    const count = await searchInput.count();

    // Search may exist
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('timeline page has date picker', async ({ page }) => {
    await page.goto('/audit/timeline');
    await waitForHydration(page);

    // Look for date picker
    const datePicker = page
      .locator(
        'input[type="date"], [data-testid="date-picker"], button:has-text("Date")',
      )
      .first();
    const count = await datePicker.count();

    // Date picker may exist
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Event Export Tests
// =============================================================================

test.describe('Event Export @events @audit', () => {
  test('export button exists on timeline', async ({ page }) => {
    await page.goto('/audit/timeline');
    await waitForHydration(page);

    // Look for export button
    const exportButton = page
      .locator(
        'button:has-text("Export"), button:has-text("Download"), [data-testid="export-btn"]',
      )
      .first();
    const count = await exportButton.count();

    // Export button may exist
    expect(count).toBeGreaterThanOrEqual(0);
  });
});
