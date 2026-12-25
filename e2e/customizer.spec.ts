/**
 * Customizer E2E Tests
 *
 * Tests for the unit customizer, focusing on aerospace fighters in Phase 8.
 * Future phases will add vehicle, OmniMech, and exotic mech tests.
 *
 * @tags @customizer
 */

import { test, expect, type Page } from '@playwright/test';

import {
  waitForTabManagerStoreReady,
  createAerospaceUnit,
  createVehicleUnit,
  createMechUnit,
  createOmniMechUnit,
  getActiveTabId,
  getAerospaceState,
  getVehicleState,
  getMechState,
  getOmniMechState,
  setUnitIsOmni,
  setBaseChassisHeatSinks,
  closeTab,
} from './fixtures/customizer';
import { AerospaceCustomizerPage } from './pages/customizer.page';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(30000);

// Helper to wait for page hydration
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500); // Extra time for React hydration
}

// =============================================================================
// Aerospace Structure Tab Tests
// =============================================================================

test.describe('Aerospace Structure Tab @customizer', () => {
  let customizerPage: AerospaceCustomizerPage;
  let aerospaceId: string;

  test.beforeEach(async ({ page }) => {
    customizerPage = new AerospaceCustomizerPage(page);

    // Navigate to customizer first to initialize stores
    await customizerPage.navigate();
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    // Create an aerospace unit
    aerospaceId = await createAerospaceUnit(page, {
      name: 'Test Aerospace Fighter',
      tonnage: 50,
      techBase: 'InnerSphere',
    });

    // Navigate to the aerospace unit
    await customizerPage.navigateToUnit(aerospaceId, 'structure');
    await waitForHydration(page);
  });

  test.afterEach(async ({ page }) => {
    // Clean up
    try {
      await closeTab(page, aerospaceId);
    } catch {
      // Ignore cleanup errors
    }
  });

  test('structure tab is visible when aerospace unit loaded', async ({
    page,
  }) => {
    await expect
      .poll(() => customizerPage.isAerospaceCustomizerVisible())
      .toBe(true);
    expect(await getActiveTabId(page)).toBe(aerospaceId);
    const state = await getAerospaceState(page, aerospaceId);
    expect(state?.name).toBe('Test Aerospace Fighter');
    expect(state?.tonnage).toBe(50);
  });
});

// =============================================================================
// Aerospace Unit Creation Tests
// =============================================================================

test.describe('Aerospace Unit Creation @customizer', () => {
  let customizerPage: AerospaceCustomizerPage;

  test.beforeEach(async ({ page }) => {
    customizerPage = new AerospaceCustomizerPage(page);
    await customizerPage.navigate();
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('aerospace unit has required stats', async ({ page }) => {
    const unitId = await createAerospaceUnit(page, {
      name: 'Stats Test Fighter',
      tonnage: 50,
    });

    const state = await getAerospaceState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.safeThrust).toBeGreaterThan(0);
    // add-aerospace-construction replaced `fuel` with `fuelTons` (allocated
    // tonnage) + computed `fuelPoints` (aerospaceState.ts:187,193).
    expect(state?.fuelTons).toBeGreaterThan(0);
    expect(state?.fuelPoints).toBeGreaterThan(0);
    expect(state?.heatSinks).toBeGreaterThan(0);

    await closeTab(page, unitId);
  });
});

// =============================================================================
// Aerospace Tab Navigation Tests
// =============================================================================

test.describe('Aerospace Tab Navigation @customizer', () => {
  let customizerPage: AerospaceCustomizerPage;
  let aerospaceId: string;

  test.beforeEach(async ({ page }) => {
    customizerPage = new AerospaceCustomizerPage(page);
    await customizerPage.navigate();
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    aerospaceId = await createAerospaceUnit(page, {
      name: 'Nav Test Fighter',
      tonnage: 50,
    });
  });

  test.afterEach(async ({ page }) => {
    try {
      await closeTab(page, aerospaceId);
    } catch {
      // Ignore
    }
  });

  test('multiple aerospace units can be created', async ({ page }) => {
    // Create a second unit
    const secondId = await createAerospaceUnit(page, {
      name: 'Second Fighter',
      tonnage: 65,
    });

    // Both units should exist
    const state1 = await getAerospaceState(page, aerospaceId);
    const state2 = await getAerospaceState(page, secondId);

    expect(state1?.name).toBe('Nav Test Fighter');
    expect(state2?.name).toBe('Second Fighter');
    expect(state2?.tonnage).toBe(65);

    // Cleanup
    await closeTab(page, secondId);
  });
});

test.describe('Vehicle Unit Creation @customizer @vehicle', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('can create light vehicle', async ({ page }) => {
    const unitId = await createVehicleUnit(page, {
      name: 'Light Tank',
      tonnage: 15,
    });

    const state = await getVehicleState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.tonnage).toBe(15);
    expect(state?.name).toBe('Light Tank');

    await closeTab(page, unitId);
  });

  test('vehicle has required stats', async ({ page }) => {
    const unitId = await createVehicleUnit(page, {
      name: 'Stats Test Vehicle',
      tonnage: 50,
    });

    const state = await getVehicleState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.cruiseMP).toBeGreaterThan(0);
    expect(state?.flankMP).toBeGreaterThan(0);
    expect(state?.engineRating).toBeGreaterThan(0);

    await closeTab(page, unitId);
  });

  test('vehicle has correct movement calculations', async ({ page }) => {
    const unitId = await createVehicleUnit(page, {
      name: 'Movement Test Vehicle',
      tonnage: 40,
    });

    const state = await getVehicleState(page, unitId);
    expect(state).not.toBeNull();
    // Flank MP is 1.5x cruise MP, rounded up
    expect(state?.flankMP).toBe(Math.ceil(state!.cruiseMP * 1.5));

    await closeTab(page, unitId);
  });
});

test.describe('Vehicle Structure Tab @customizer @vehicle', () => {
  let vehicleId: string;

  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    vehicleId = await createVehicleUnit(page, {
      name: 'Structure Test Vehicle',
      tonnage: 50,
    });

    // Navigate to the vehicle unit
    await page.goto(`/customizer/${vehicleId}/structure`);
    await waitForHydration(page);
  });

  test.afterEach(async ({ page }) => {
    try {
      await closeTab(page, vehicleId);
    } catch {
      // Ignore cleanup errors
    }
  });

  test('vehicle is active in tab manager', async ({ page }) => {
    expect(await getActiveTabId(page)).toBe(vehicleId);
    const state = await getVehicleState(page, vehicleId);
    expect(state?.name).toBe('Structure Test Vehicle');
    expect(state?.tonnage).toBe(50);
  });
});

test.describe('Vehicle Tab Navigation @customizer @vehicle', () => {
  let vehicleId: string;

  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    vehicleId = await createVehicleUnit(page, {
      name: 'Nav Test Vehicle',
      tonnage: 50,
    });
  });

  test.afterEach(async ({ page }) => {
    try {
      await closeTab(page, vehicleId);
    } catch {
      // Ignore
    }
  });

  test('multiple vehicles can be created', async ({ page }) => {
    const secondId = await createVehicleUnit(page, {
      name: 'Second Vehicle',
      tonnage: 80,
    });

    const state1 = await getVehicleState(page, vehicleId);
    const state2 = await getVehicleState(page, secondId);

    expect(state1?.name).toBe('Nav Test Vehicle');
    expect(state2?.name).toBe('Second Vehicle');
    expect(state2?.tonnage).toBe(80);

    await closeTab(page, secondId);
  });
});

test.describe('Vehicle Motion Types @customizer @vehicle', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('wheeled vehicle has correct motion type', async ({ page }) => {
    const unitId = await createVehicleUnit(page, {
      name: 'Wheeled Vehicle',
      tonnage: 60,
      motionType: 'Wheeled',
    });

    const state = await getVehicleState(page, unitId);
    expect(state?.motionType).toBe('Wheeled');

    await closeTab(page, unitId);
  });

  test('default vehicle is tracked', async ({ page }) => {
    const unitId = await createVehicleUnit(page, {
      name: 'Default Vehicle',
      tonnage: 50,
    });

    const state = await getVehicleState(page, unitId);
    // Default motion type should be Tracked
    expect(state?.motionType).toBe('Tracked');

    await closeTab(page, unitId);
  });
});

// =============================================================================
// OmniMech Customizer Tests (Phase 10)
// =============================================================================

test.describe('OmniMech Unit Creation @customizer @omnimech', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('can create OmniMech unit directly', async ({ page }) => {
    const unitId = await createOmniMechUnit(page, {
      name: 'Test OmniMech',
      tonnage: 75,
    });

    const state = await getOmniMechState(page, unitId);
    expect(state).not.toBeNull();
    expect(state?.isOmni).toBe(true);
    expect(state?.tonnage).toBe(75);

    await closeTab(page, unitId);
  });

  test('can convert standard mech to OmniMech', async ({ page }) => {
    // Create standard mech
    const unitId = await createMechUnit(page, {
      name: 'Standard Mech',
      tonnage: 50,
    });

    // Verify it starts as non-Omni
    let state = await getMechState(page, unitId);
    expect(state?.isOmni).toBe(false);

    // Convert to OmniMech
    await setUnitIsOmni(page, unitId, true);

    // Verify conversion
    state = await getMechState(page, unitId);
    expect(state?.isOmni).toBe(true);

    await closeTab(page, unitId);
  });

  test('can revert OmniMech to standard mech', async ({ page }) => {
    // Create OmniMech
    const unitId = await createOmniMechUnit(page, {
      name: 'Revert Test OmniMech',
      tonnage: 65,
    });

    // Verify it's OmniMech
    let state = await getOmniMechState(page, unitId);
    expect(state?.isOmni).toBe(true);

    // Revert to standard
    await setUnitIsOmni(page, unitId, false);

    // Verify reversion
    state = await getOmniMechState(page, unitId);
    expect(state?.isOmni).toBe(false);

    await closeTab(page, unitId);
  });
});

test.describe('OmniMech Base Chassis Heat Sinks @customizer @omnimech', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);
  });

  test('can update baseChassisHeatSinks after creation', async ({ page }) => {
    const unitId = await createOmniMechUnit(page, {
      name: 'HS Update OmniMech',
      tonnage: 75,
    });

    // Initial should be -1 (auto)
    let state = await getOmniMechState(page, unitId);
    expect(state?.baseChassisHeatSinks).toBe(-1);

    // Update to specific value
    await setBaseChassisHeatSinks(page, unitId, 15);

    // Verify update
    state = await getOmniMechState(page, unitId);
    expect(state?.baseChassisHeatSinks).toBe(15);

    await closeTab(page, unitId);
  });

  test('can reset baseChassisHeatSinks to auto (-1)', async ({ page }) => {
    const unitId = await createOmniMechUnit(page, {
      name: 'HS Reset OmniMech',
      tonnage: 60,
      baseChassisHeatSinks: 10,
    });

    // Initial should be 10
    let state = await getOmniMechState(page, unitId);
    expect(state?.baseChassisHeatSinks).toBe(10);

    // Reset to auto
    await setBaseChassisHeatSinks(page, unitId, -1);

    // Verify reset
    state = await getOmniMechState(page, unitId);
    expect(state?.baseChassisHeatSinks).toBe(-1);

    await closeTab(page, unitId);
  });
});

test.describe('OmniMech Tab Navigation @customizer @omnimech', () => {
  let omniMechId: string;

  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    omniMechId = await createOmniMechUnit(page, {
      name: 'Nav Test OmniMech',
      tonnage: 75,
    });
  });

  test.afterEach(async ({ page }) => {
    try {
      await closeTab(page, omniMechId);
    } catch {
      // Ignore cleanup errors
    }
  });

  test('OmniMech is selected after navigation', async ({ page }) => {
    await page.goto(`/customizer/${omniMechId}`);
    await waitForHydration(page);

    expect(await getActiveTabId(page)).toBe(omniMechId);
    const state = await getOmniMechState(page, omniMechId);
    expect(state).not.toBeNull();
    expect(state?.name).toContain('Nav Test OmniMech');
    expect(state?.isOmni).toBe(true);
  });

  test('multiple OmniMechs can be created', async ({ page }) => {
    const secondId = await createOmniMechUnit(page, {
      name: 'Second OmniMech',
      tonnage: 85,
    });

    const state1 = await getOmniMechState(page, omniMechId);
    const state2 = await getOmniMechState(page, secondId);

    expect(state1?.name).toContain('Nav Test OmniMech');
    expect(state2?.name).toBe('Second OmniMech');
    expect(state1?.isOmni).toBe(true);
    expect(state2?.isOmni).toBe(true);

    await closeTab(page, secondId);
  });
});

test.describe('OmniMech UI Elements @customizer @omnimech', () => {
  let omniMechId: string;

  test.beforeEach(async ({ page }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await waitForTabManagerStoreReady(page);

    omniMechId = await createOmniMechUnit(page, {
      name: 'UI Test OmniMech',
      tonnage: 75,
    });

    // Navigate to the unit
    await page.goto(`/customizer/${omniMechId}`);
    await waitForHydration(page);
  });

  test.afterEach(async ({ page }) => {
    try {
      await closeTab(page, omniMechId);
    } catch {
      // Ignore
    }
  });

  test('overview shows the OmniMech checkbox and Reset Chassis', async ({
    page,
  }) => {
    await page.goto(`/customizer/${omniMechId}/overview`);
    await expect(page.getByTestId('omnimech-checkbox')).toBeChecked();
    await expect(page.getByTestId('reset-chassis-button')).toBeVisible();
  });
});
