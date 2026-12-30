/**
 * Cross-Feature Integration E2E Tests
 *
 * Tests that verify multiple features working together in realistic
 * user workflows.
 *
 * @tags @integration
 */
import { test, expect, type Page } from '@playwright/test';

import {
  waitForTabManagerStoreReady,
  createMechUnit,
  closeTab,
} from './fixtures/customizer';
import { showForce, openBattleRoster } from './helpers/battleRail';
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
  await expect(battleAdvance(page)).toContainText('Roll Initiative');
}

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
    await showForce(rail, 'allied');
    await expect(
      rail.getByTestId('rail-force-allied-list').getByRole('button'),
    ).toHaveAccessibleName(/Atlas AS7-D/);
    await showForce(rail, 'opposing');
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
    const orders = page.getByTestId('movement-step');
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
    await page.getByRole('link', { name: 'Watch Demo Replay' }).click();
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
    const scrubber = page.getByRole('slider', { name: 'Timeline Scrubber' });
    await expect(scrubber).toHaveAttribute('aria-valuetext', /^Event 0,/, {
      timeout: 10_000,
    });
    const position = async () =>
      Number(await scrubber.getAttribute('aria-valuenow'));
    const start = await position();
    const stepForward = page.getByTestId('replay-btn-step-forward');
    const toEnd = page.getByTestId('replay-btn-skip-forward');
    await stepForward.click();
    await expect(scrubber).toHaveAttribute('aria-valuetext', /^Event 1,/);
    await toEnd.click();
    // At the last recorded event there is nothing further to step into.
    await expect(toEnd).toBeDisabled();
    await expect(stepForward).toBeDisabled();
    await expect(scrubber).not.toHaveAttribute(
      'aria-valuetext',
      /^Event [01],/,
    );
    await expect.poll(position).toBeGreaterThan(start);
    await expect(page.getByTestId('replay-current-stage')).toBeVisible();
    await page.getByTestId('replay-btn-skip-back').click();
    await expect(scrubber).toHaveAttribute('aria-valuetext', /^Event 0,/);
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
    await unitsLink.click();
    await expect(page).toHaveURL(/units/);
  });
});

// =============================================================================
// Navigation Integration
// =============================================================================

test.describe('Navigation Integration @integration @navigation', () => {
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
    await expect(battleAdvance(page)).toContainText('Roll Initiative');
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
});
