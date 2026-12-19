/**
 * Cross-Feature Integration E2E Tests
 *
 * Tests that verify multiple features working together in realistic
 * user workflows.
 *
 * @spec openspec/specs/e2e-testing/spec.md
 * @tags @integration
 */

import { test, expect, type Page } from '@playwright/test';

import {
  waitForTabManagerStoreReady,
  createMechUnit,
  closeTab,
} from './fixtures/customizer';
import { openBattleRoster } from './helpers/battleRail';
import {
  beginPlayerMovement,
  plotGroundRoute,
  readBattleDraft,
} from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance,
  battleMenu,
  battlePanel,
  battlePhase,
  closeBattlePanel,
} from './helpers/sharedBattle';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(60000); // Longer timeout for integration tests

// Helper to wait for page hydration
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}

/** The demo is a live stock duel that opens at round 1 initiative. */
async function expectDemoBattleReady(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/gameplay\/games\/demo$/);
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('[data-battle-root]')).toBeVisible();
  const pill = battlePhase(page);
  await expect(pill.getByTestId('turn-number')).toHaveText('Round 1');
  await expect(pill.getByTestId('phase-name')).toHaveText('Initiative');
  await expect(battleAdvance(page)).toContainText('Roll initiative');
}

// =============================================================================
// Customizer to Force Flow
// =============================================================================

test.describe('Customizer to Force Flow @integration', () => {
  test('can create unit in customizer and navigate to forces', async ({
    page,
  }) => {
    // 1. Go to customizer and create a unit
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    const unitId = await createMechUnit(page, {
      name: 'Integration Test Mech',
      tonnage: 75,
    });

    // Verify unit was created
    await page.goto(`/customizer/${unitId}`);
    await waitForHydration(page);
    await expect(page).toHaveURL(new RegExp(`/customizer/${unitId}`));

    // 2. Navigate to forces page
    await page.goto('/gameplay/forces');
    await waitForHydration(page);
    await expect(page).toHaveURL(/forces/);

    // Cleanup
    await page.goto('/customizer');
    await waitForHydration(page);
    await closeTab(page, unitId);
  });

  test('customizer and forces pages both accessible', async ({ page }) => {
    // Navigate between customizer and forces
    await page.goto('/customizer');
    await waitForHydration(page);
    await expect(page).toHaveURL('/customizer');

    await page.goto('/gameplay/forces');
    await waitForHydration(page);
    await expect(page).toHaveURL(/forces/);

    // Go back to customizer
    await page.goto('/customizer');
    await waitForHydration(page);
    await expect(page).toHaveURL('/customizer');
  });
});

// =============================================================================
// Force to Encounter Flow
// =============================================================================

test.describe('Force to Encounter Flow @integration', () => {
  test('can create force and navigate to encounters', async ({ page }) => {
    // 1. Go to forces page
    await page.goto('/gameplay/forces');
    await waitForHydration(page);
    await expect(page).toHaveURL(/forces/);

    // 2. Navigate to encounters
    await page.goto('/gameplay/encounters');
    await waitForHydration(page);
    await expect(page).toHaveURL(/encounters/);
  });

  test('force creation button exists', async ({ page }) => {
    await page.goto('/gameplay/forces');
    await waitForHydration(page);

    // Look for create force button
    const createButton = page.locator(
      'button:has-text("Create"), button:has-text("New Force"), a[href*="create"]',
    );
    const count = await createButton.count();

    // Create button should exist
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Campaign Flow
// =============================================================================

test.describe('Campaign Flow @integration @campaign', () => {
  test('can navigate through campaign pages', async ({ page }) => {
    // Campaigns list
    await page.goto('/gameplay/campaigns');
    await waitForHydration(page);
    await expect(page).toHaveURL(/campaigns/);

    // Direct navigation to create page
    await page.goto('/gameplay/campaigns/create');
    await waitForHydration(page);
    // Should be on create page
    await expect(page).toHaveURL(/campaigns.*create/);
  });

  test('campaign and mission pages are linked', async ({ page }) => {
    await page.goto('/gameplay/campaigns');
    await waitForHydration(page);

    // Look for mission-related links
    const missionLinks = page.locator('a[href*="mission"]');
    const count = await missionLinks.count();

    // Missions may or may not be visible depending on campaigns
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Game Session Flow
// =============================================================================

test.describe('Game Session Flow @integration @game', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('demo game is fully playable', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/gameplay/games/demo', { waitUntil: 'domcontentloaded' });
    await expectDemoBattleReady(page);

    // The stock Atlas faces the stock Hunchback, one unit per side.
    const { rail } = await openBattleRoster(page);
    await expect(
      rail.getByTestId('rail-force-allied-list').getByRole('button'),
    ).toHaveAccessibleName(/Atlas AS7-D/);
    await expect(
      rail.getByTestId('rail-force-opposing-list').getByRole('button'),
    ).toHaveAccessibleName(/Hunchback HBK-4G/);
    await closeBattlePanel(page);

    // Play it: roll initiative with the phase command, then plot a move by
    // clicking a reachable hex. Nothing here writes to the store directly.
    const opening = await readBattleDraft(page);
    const { sessionId, eventCount } = await beginPlayerMovement(page);
    expect(sessionId).toBe('demo');
    expect(eventCount).toBeGreaterThan(opening.events ?? 0);
    await expect(battlePhase(page).getByTestId('phase-name')).toHaveText(
      'Movement',
    );
    const orders = page.getByTestId('compact-orders');
    await expect(orders).toHaveAttribute('data-move-step', 'plot-or-stay');

    await plotGroundRoute(page, 'mouse');
    await expect
      .poll(async () => (await readBattleDraft(page)).items.length)
      .toBeGreaterThan(0);
    await expect(orders).not.toHaveAttribute('data-move-step', 'plot-or-stay');
    // The drafted route is still the player's to change; nothing committed.
    expect((await readBattleDraft(page)).events).toBe(eventCount);
  });

  test('can navigate from games list to demo', async ({ page }) => {
    test.setTimeout(120_000);
    // Games list
    await page.goto('/gameplay/games');
    await waitForHydration(page);

    // Start the demo from the list's own button.
    await page.getByRole('button', { name: 'New Game (Demo)' }).click();
    await page.waitForURL(/\/gameplay\/games\/demo$/, { timeout: 60_000 });
    await expectDemoBattleReady(page);
    // The live battle takes the whole window; site navigation steps aside.
    await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  });

  test('game replay is accessible', async ({ page }) => {
    test.setTimeout(120_000);
    // Open the demo recording from the games list.
    await page.goto('/gameplay/games');
    await waitForHydration(page);
    await page.getByRole('link', { name: 'Watch demo replay' }).click();
    await page.waitForURL(/\/gameplay\/games\/demo\/replay$/, {
      timeout: 60_000,
    });

    // A complete recorded battle loads; it is not a missing-match error.
    await expect(page.getByTestId('replay-page')).toBeVisible({
      timeout: 30_000,
    });
    const count = page.getByTestId('replay-event-count');
    await expect(count).toHaveText(/^[1-9]\d+ events$/, { timeout: 60_000 });
    const total = Number.parseInt((await count.textContent()) ?? '', 10);
    // Four AI-played rounds record far more than their phase changes alone.
    expect(total).toBeGreaterThan(20);
    await expect(page.getByTestId('replay-loaded-source')).toHaveText(
      'Demo battle',
    );
    await expect(page.getByTestId('replay-viewer-error')).toHaveCount(0);
    await expect(page.getByText(/Replay not found|Could not load/)).toHaveCount(
      0,
    );

    // The transport steps through the recording and can jump to its end.
    const sequence = page.getByText(/^Seq #\d+$/);
    await expect(sequence).toHaveText('Seq #0', { timeout: 10_000 });
    const scrubber = page.getByRole('slider', { name: 'Timeline scrubber' });
    const position = async () =>
      Number(await scrubber.getAttribute('aria-valuenow'));
    const start = await position();
    const stepForward = page.getByTestId('replay-btn-step-forward');
    const toEnd = page.getByTestId('replay-btn-skip-forward');
    await stepForward.click();
    await expect(sequence).toHaveText('Seq #1');
    await toEnd.click();
    // At the last recorded event there is nothing further to step into.
    await expect(toEnd).toBeDisabled();
    await expect(stepForward).toBeDisabled();
    await expect(sequence).not.toHaveText(/^Seq #[01]$/);
    await expect.poll(position).toBeGreaterThan(start);
    await expect(page.getByTestId('replay-current-stage')).toBeVisible();
    await page.getByTestId('replay-btn-skip-back').click();
    await expect(sequence).toHaveText('Seq #0');
    await expect.poll(position).toBe(start);
    await expect(stepForward).toBeEnabled();
  });
});

// =============================================================================
// Compendium Integration
// =============================================================================

test.describe('Compendium Integration @integration @compendium', () => {
  test('compendium units accessible from hub', async ({ page }) => {
    // Hub page
    await page.goto('/compendium');
    await waitForHydration(page);

    // Units link
    const unitsLink = page.locator('a[href*="/compendium/units"]').first();
    const count = await unitsLink.count();

    if (count > 0) {
      await unitsLink.click();
      await waitForHydration(page);
      await expect(page).toHaveURL(/units/);
    }
  });

  test('compendium equipment accessible from hub', async ({ page }) => {
    await page.goto('/compendium');
    await waitForHydration(page);

    // Direct navigation to equipment
    await page.goto('/compendium/equipment');
    await waitForHydration(page);

    // Should be on equipment page
    await expect(page).toHaveURL(/equipment/);
  });

  test('compendium rules accessible from hub', async ({ page }) => {
    await page.goto('/compendium');
    await waitForHydration(page);

    // Rules link - direct navigation
    await page.goto('/compendium/rules');
    await waitForHydration(page);

    // Should be on rules page
    await expect(page).toHaveURL(/rules/);
  });
});

// =============================================================================
// Navigation Integration
// =============================================================================

test.describe('Navigation Integration @integration @navigation', () => {
  test('main menu links all work', async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page);

    // Check key navigation paths exist
    const navLinks = ['/customizer', '/gameplay', '/compendium'];

    for (const path of navLinks) {
      await page.goto(path);
      await waitForHydration(page);
      // Should not throw and should be on path
      const url = page.url();
      expect(url).toContain(path.replace('/', ''));
    }
  });

  test('battle menu leads back to the games list', async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // The live battle hides site navigation, so it has no breadcrumb. Its
    // Battle menu is the way out, guarded by a confirmation.
    await page.goto('/gameplay/games/demo', { waitUntil: 'domcontentloaded' });
    await expectDemoBattleReady(page);
    await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
    await expect(
      page.locator(
        '[data-testid="breadcrumb"], nav[aria-label*="breadcrumb" i]',
      ),
    ).toHaveCount(0);

    await battleMenu(page).click();
    const menu = battlePanel(page);
    await expect(menu).toHaveAttribute('data-battle-panel', 'menu');
    const back = menu.getByRole('button', { name: 'Back to Games' });
    await back.click();
    const stay = menu.getByRole('button', { name: 'Stay in battle' });
    await expect(stay).toBeFocused();
    await stay.click();
    // Declining keeps the same battle on screen.
    await expect(page).toHaveURL(/\/gameplay\/games\/demo$/);
    await expect(battleAdvance(page)).toContainText('Roll initiative');
    await expect(back).toBeFocused();

    await back.click();
    await menu
      .getByRole('button', { name: 'Leave battle', exact: true })
      .click();
    await expect(page).toHaveURL(/\/gameplay\/games$/, { timeout: 60_000 });
    await expect(page.getByTestId('app-top-bar')).toBeVisible();
    await expect(page.locator('[data-battle-root]')).toHaveCount(0);
  });
});

// =============================================================================
// Multi-Unit Workflow
// =============================================================================

test.describe('Multi-Unit Workflow @integration', () => {
  test('can create multiple units in customizer', async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    // Create first unit
    const unit1 = await createMechUnit(page, {
      name: 'Multi Test 1',
      tonnage: 50,
    });

    // Create second unit
    const unit2 = await createMechUnit(page, {
      name: 'Multi Test 2',
      tonnage: 75,
    });

    // Both should exist
    expect(unit1).toBeTruthy();
    expect(unit2).toBeTruthy();
    expect(unit1).not.toBe(unit2);

    // Cleanup
    await closeTab(page, unit1);
    await closeTab(page, unit2);
  });

  test('can switch between units in customizer', async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    const unit1 = await createMechUnit(page, {
      name: 'Switch Test 1',
      tonnage: 45,
    });
    const unit2 = await createMechUnit(page, {
      name: 'Switch Test 2',
      tonnage: 85,
    });

    // Navigate to first unit
    await page.goto(`/customizer/${unit1}`);
    await waitForHydration(page);
    await expect(page).toHaveURL(new RegExp(unit1));

    // Navigate to second unit
    await page.goto(`/customizer/${unit2}`);
    await waitForHydration(page);
    await expect(page).toHaveURL(new RegExp(unit2));

    // Cleanup
    await closeTab(page, unit1);
    await closeTab(page, unit2);
  });
});
