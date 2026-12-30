/**
 * UI Component E2E Tests
 *
 * Tests for key UI components like unit cards, armor diagrams,
 * and hex grid displays.
 *
 * @tags @ui @components
 */

import { test, expect, type Page } from '@playwright/test';

import {
  expectSharedDesktopBattle,
  openBattleRoster,
  showForce,
} from './helpers/battleRail';
import {
  beginPlayerMovement,
  plotGroundRoute,
  readBattleDraft,
} from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance,
  battlePanel,
  battlePhase,
  closeBattlePanel,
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

/** The stock duel `/gameplay/games/demo` opens: seed 987, round 1 initiative. */
const DEMO_PLAYER = { id: 'unit-player-1', name: 'Atlas AS7-D' } as const;
const DEMO_OPPONENT = { id: 'unit-opponent-1', name: 'Hunchback HBK-4G' };

/**
 * Open the playable demo at the default desktop size. The live battle fills
 * the window, so its controls float over the map instead of framing it.
 */
async function openDemoBattle(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/gameplay/games/demo', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(battleAdvance(page)).toContainText('Roll Initiative');
}

/** Focus the player's Mech from the turn order, then open its sheet. */
async function openDemoRecordSheet(page: Page): Promise<void> {
  const { rail } = await openBattleRoster(page);
  await rail.getByTestId(`rail-unit-${DEMO_PLAYER.id}`).click();
  await expect(page.getByTestId('desktop-battle')).toHaveAttribute(
    'data-focus-unit',
    DEMO_PLAYER.id,
  );
  await expect(battlePanel(page)).toBeHidden();
  const inspect = page.getByTestId('compact-unit');
  await expect(inspect).toHaveAccessibleName(`Inspect ${DEMO_PLAYER.name}`);
  await inspect.click();
  await expect(battlePanel(page)).toHaveAttribute('data-battle-panel', 'unit');
  await expect(inspect).toHaveAttribute('aria-expanded', 'true');
}

// =============================================================================
// Unit Card Tests
// =============================================================================

test.describe('Unit Card Components @ui @components @unit-card', () => {
  test('unit detail page loads', async ({ page }) => {
    await page.goto('/compendium/units');
    await waitForHydration(page);

    await page.locator('a[href*="/compendium/units/"]').first().click();
    await expect(page).toHaveURL(/\/compendium\/units\//);
  });
});

// =============================================================================
// Hex Grid Tests
// =============================================================================

test.describe('Hex Grid Components @ui @components @hex-grid', () => {
  test('demo game has hex map', async ({ page }) => {
    await openDemoBattle(page);

    // One board fills the whole window; nothing reserves a row or a column.
    const map = page.getByTestId('hex-map-container');
    await expect(map).toHaveCount(1);
    await expect
      .poll(async () => {
        const box = await map.boundingBox();
        return (
          box && {
            width: Math.round(box.width),
            height: Math.round(box.height),
          }
        );
      })
      .toEqual(page.viewportSize());
    await expect(page.getByTestId('map-projection-layer')).toHaveAttribute(
      'data-projection-mode',
      'tabletop',
    );
    await expectSharedDesktopBattle(page);
  });

  test('unit tokens visible on map', async ({ page }) => {
    await openDemoBattle(page);

    // Both stock units of the duel stand on the board.
    for (const unit of [DEMO_PLAYER, DEMO_OPPONENT]) {
      const label = page.locator(
        `[data-testid="tabletop-label"][data-unit-id="${unit.id}"]`,
      );
      await expect(label).toBeVisible();
      await expect(label).toBeInViewport();
    }

    // The turn order names the same two units, one per side. It unfolds one
    // side at a time.
    const { rail } = await openBattleRoster(page);
    for (const [side, unit] of [
      ['allied', DEMO_PLAYER],
      ['opposing', DEMO_OPPONENT],
    ] as const) {
      const list = await showForce(rail, side);
      const units = list.locator('button[data-testid^="rail-unit-"]');
      await expect(units).toHaveCount(1);
      await expect(units).toHaveAttribute(
        'data-testid',
        `rail-unit-${unit.id}`,
      );
      await expect(units).toHaveAccessibleName(new RegExp(unit.name));
    }
  });

  test('zoom controls exist', async ({ page }) => {
    await openDemoBattle(page);

    // Zoom and reset sit on the map itself, one of each, ready for a click.
    const camera = page.getByTestId('compact-lens');
    for (const id of ['zoom-in-btn', 'zoom-out-btn', 'reset-view-btn']) {
      const control = page.getByTestId(id);
      await expect(control).toHaveCount(1);
      await expect(camera.getByTestId(id)).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
    }

    // Zooming moves the camera; reset undoes it. Neither issues an order.
    const before = await readBattleDraft(page);
    const view = page.getByTestId('map-viewport-sizer');
    const initial = await view.getAttribute('viewBox');
    await page.getByTestId('zoom-in-btn').click();
    await expect(view).not.toHaveAttribute('viewBox', initial!);
    const zoomed = await view.getAttribute('viewBox');
    await page.getByTestId('reset-view-btn').click();
    await expect(view).not.toHaveAttribute('viewBox', zoomed!);
    expect(await readBattleDraft(page)).toEqual(before);
  });

  test('map is interactive', async ({ page }) => {
    test.setTimeout(90_000);
    await openDemoBattle(page);

    // Roll initiative, then plot a real route by clicking a reachable hex.
    const { eventCount } = await beginPlayerMovement(page);
    await expect(battlePhase(page)).toContainText('Movement');
    expect((await readBattleDraft(page)).items).toEqual([]);
    await plotGroundRoute(page, 'mouse');
    await expect
      .poll(async () => (await readBattleDraft(page)).items.length)
      .toBeGreaterThan(0);
    // Plotting drafts the move. It commits nothing until the player locks in.
    expect((await readBattleDraft(page)).events).toBe(eventCount);
    await expect(page.getByTestId('movement-step')).not.toHaveAttribute(
      'data-move-step',
      'plot-or-stay',
    );
    await expect(page.getByTestId('hex-map-container')).toBeVisible();
  });
});

// =============================================================================
// Record Sheet Display Tests
// =============================================================================

test.describe('Record Sheet Display @ui @components @record-sheet', () => {
  test('record sheet visible in game', async ({ page }) => {
    await openDemoBattle(page);

    // No sheet covers the board until the player asks for one.
    await expect(page.getByTestId('record-sheet-panel')).toBeHidden();
    await openDemoRecordSheet(page);

    const sheet = page.getByTestId('record-sheet-panel');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId('record-sheet')).toBeVisible();
    await expect(sheet.getByTestId('record-sheet')).toHaveAccessibleName(
      /Atlas.*record sheet/,
    );
    await expect(battlePanel(page)).toBeInViewport({ ratio: 1 });

    // Escape puts the sheet away and hands focus back to its opener.
    await closeBattlePanel(page);
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('compact-unit')).toBeFocused();
  });

  test('armor status display exists', async ({ page }) => {
    await openDemoBattle(page);
    await openDemoRecordSheet(page);

    const armor = page
      .getByTestId('record-sheet-panel')
      .getByTestId('armor-structure-section');
    await armor.scrollIntoViewIfNeeded();
    await expect(armor).toBeVisible();
    // An undamaged Atlas lists real armor values, not an empty frame.
    await expect(armor).toContainText(/\d/);
  });

  test('heat tracker exists', async ({ page }) => {
    await openDemoBattle(page);
    await openDemoRecordSheet(page);

    const sinks = page
      .getByTestId('record-sheet-panel')
      .getByTestId('record-sheet-heat-sinks');
    await expect(sinks).toBeHidden();
    await battlePanel(page).getByRole('tab', { name: 'Details' }).click();
    await sinks.scrollIntoViewIfNeeded();
    await expect(sinks).toBeVisible();
    // A real count for the loaded design, not an empty placeholder.
    await expect(sinks).toHaveText(/^\s*[1-9]\d* sinks\s*$/);
  });
});

// =============================================================================
// Action Bar Tests
// =============================================================================

test.describe('Action Bar Components @ui @components @action-bar', () => {
  test('action bar visible in game', async ({ page }) => {
    await openDemoBattle(page);

    // The phase command is the one action offered before initiative.
    const advance = battleAdvance(page);
    await expect(advance).toHaveCount(1);
    await expect(advance).toBeEnabled();
    await expect(advance).toBeInViewport({ ratio: 1 });
    await advance.click({ trial: true });
    // No unit owes an order yet, so Orders and Pass stay off the board.
    await expect(page.getByTestId('compact-orders')).toHaveCount(0);
    await expect(page.getByTestId('movement-step')).toHaveCount(0);
    await expect(page.locator('[data-battle-panel="orders"]')).toHaveCount(0);
    await expect(page.getByTestId('compact-pass')).toHaveCount(0);
    await expectSharedDesktopBattle(page);
  });

  test('phase banner visible', async ({ page }) => {
    await openDemoBattle(page);

    // The phase pill carries the round and stage and opens the turn order.
    const pill = battlePhase(page);
    await expect(pill).toBeInViewport({ ratio: 1 });
    await expect(pill.getByTestId('turn-number')).toHaveText('Round 1');
    await expect(pill.getByTestId('phase-name')).toHaveText('Initiative');
    await expect(pill).toHaveAccessibleDescription(/Roll initiative/);
    await expect(pill).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('tactical-turn-rail')).toBeHidden();
  });
});
