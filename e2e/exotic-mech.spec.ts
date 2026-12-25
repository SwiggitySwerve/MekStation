/**
 * Exotic Mech E2E Tests
 *
 * Tests for exotic BattleMech configurations: QuadMech, LAM, Tripod
 * These tests verify that exotic mechs can be created, configured, and
 * display correctly in the customizer.
 *
 * @tags @customizer @exotic
 */

import { test, expect, type Page } from '@playwright/test';

import {
  waitForTabManagerStoreReady,
  createQuadMech,
  createLAM,
  createTripodMech,
  getExoticMechState,
  setLAMMode,
  closeTab,
} from './fixtures/customizer';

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
// QuadMech Tests
// =============================================================================

test.describe('QuadMech Customizer @customizer @exotic @quad', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('can create QuadMech unit', async ({ page }) => {
    const unitId = await createQuadMech(page, {
      name: 'Test Quad',
      tonnage: 75,
    });

    const state = await getExoticMechState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.configuration).toBe('Quad');
    expect(state?.tonnage).toBe(75);

    await closeTab(page, unitId);
  });

  test('can navigate to QuadMech in customizer', async ({ page }) => {
    const unitId = await createQuadMech(page, {
      name: 'Nav Test Quad',
      tonnage: 55,
    });

    await page.goto(`/customizer/${unitId}`);
    await waitForHydration(page);

    await expect(page).toHaveURL(new RegExp(`/customizer/${unitId}`));

    const state = await getExoticMechState(page, unitId);
    expect(state?.configuration).toBe('Quad');

    await closeTab(page, unitId);
  });
});

// =============================================================================
// LAM (Land-Air Mech) Tests
// =============================================================================

test.describe('LAM Customizer @customizer @exotic @lam', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('can create LAM unit', async ({ page }) => {
    const unitId = await createLAM(page, {
      name: 'Test LAM',
      tonnage: 50,
    });

    const state = await getExoticMechState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.configuration).toBe('LAM');
    expect(state?.tonnage).toBe(50);

    await closeTab(page, unitId);
  });

  test('LAM starts in Mech mode and changes to the other two', async ({
    page,
  }) => {
    const unitId = await createLAM(page, {
      name: 'Mode Test LAM',
      tonnage: 45,
    });

    expect((await getExoticMechState(page, unitId))?.lamMode).toBe('Mech');
    for (const mode of ['AirMech', 'Fighter'] as const) {
      await setLAMMode(page, unitId, mode);
      expect((await getExoticMechState(page, unitId))?.lamMode).toBe(mode);
    }

    await closeTab(page, unitId);
  });

  test('can navigate to LAM in customizer', async ({ page }) => {
    const unitId = await createLAM(page, {
      name: 'Nav Test LAM',
      tonnage: 45,
    });

    await page.goto(`/customizer/${unitId}`);
    await waitForHydration(page);

    await expect(page).toHaveURL(new RegExp(`/customizer/${unitId}`));

    const state = await getExoticMechState(page, unitId);
    expect(state?.configuration).toBe('LAM');

    await closeTab(page, unitId);
  });
});

// =============================================================================
// Tripod Mech Tests
// =============================================================================

test.describe('Tripod Mech Customizer @customizer @exotic @tripod', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('can create Tripod mech unit', async ({ page }) => {
    const unitId = await createTripodMech(page, {
      name: 'Test Tripod',
      tonnage: 80,
    });

    const state = await getExoticMechState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.configuration).toBe('Tripod');
    expect(state?.tonnage).toBe(80);

    await closeTab(page, unitId);
  });

  test('can navigate to Tripod in customizer', async ({ page }) => {
    const unitId = await createTripodMech(page, {
      name: 'Nav Test Tripod',
      tonnage: 90,
    });

    await page.goto(`/customizer/${unitId}`);
    await waitForHydration(page);

    await expect(page).toHaveURL(new RegExp(`/customizer/${unitId}`));

    const state = await getExoticMechState(page, unitId);
    expect(state?.configuration).toBe('Tripod');

    await closeTab(page, unitId);
  });
});

// =============================================================================
// Configuration Switching Tests
// =============================================================================

test.describe('Exotic Mech Configuration Switching @customizer @exotic', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('multiple exotic mechs can coexist', async ({ page }) => {
    // Create one of each type
    const quadId = await createQuadMech(page, { name: 'Quad A', tonnage: 60 });
    const lamId = await createLAM(page, { name: 'LAM B', tonnage: 50 });
    const tripodId = await createTripodMech(page, {
      name: 'Tripod C',
      tonnage: 80,
    });

    // Verify all exist with correct configurations
    const quadState = await getExoticMechState(page, quadId);
    const lamState = await getExoticMechState(page, lamId);
    const tripodState = await getExoticMechState(page, tripodId);

    expect(quadState?.configuration).toBe('Quad');
    expect(lamState?.configuration).toBe('LAM');
    expect(tripodState?.configuration).toBe('Tripod');

    // Cleanup
    await closeTab(page, quadId);
    await closeTab(page, lamId);
    await closeTab(page, tripodId);
  });
});
