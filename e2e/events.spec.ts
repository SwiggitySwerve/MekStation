/**
 * Event Store E2E Tests
 *
 * Tests for the event store system including event recording,
 * timeline display, and event querying.
 *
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
  await expect(battleAdvance(page)).toContainText('Roll Initiative');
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
    await expect(battleAdvance(page)).toContainText('Roll Initiative');
  });
});
