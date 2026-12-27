/**
 * Store Test Helpers
 *
 * Utilities for testing Zustand stores, including test factory functions.
 */

import { StoreApi } from 'zustand';

import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  IComponentTechBases,
  TechBaseMode,
  createDefaultComponentTechBases,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { IComponentSelections } from '@/unit-editor/multiUnitTabs';
import {
  UnitState,
  UnitStore,
  CreateUnitOptions,
  createDefaultUnitState,
} from '@/unit-editor/unitState';

// =============================================================================
// Test Unit Factory
// =============================================================================

/**
 * Default test unit options
 */
export const DEFAULT_TEST_UNIT_OPTIONS: CreateUnitOptions = {
  name: 'Test Mech',
  tonnage: 50,
  techBase: TechBase.INNER_SPHERE,
  walkMP: 4,
};

/**
 * Create test unit options with overrides
 */
export function createTestUnitOptions(
  overrides: Partial<CreateUnitOptions> = {},
): CreateUnitOptions {
  return {
    ...DEFAULT_TEST_UNIT_OPTIONS,
    ...overrides,
  };
}

/**
 * Create a test unit state with overrides
 */
export function createTestUnitState(
  overrides: Partial<CreateUnitOptions> = {},
): UnitState {
  return createDefaultUnitState(createTestUnitOptions(overrides));
}

/**
 * Create a test store with optional overrides
 */
export function createTestStore(
  overrides: Partial<CreateUnitOptions> = {},
): StoreApi<UnitStore> {
  const state = createTestUnitState(overrides);
  return createUnitStore(state);
}

/**
 * Create an Inner Sphere test store
 */
export function createISTestStore(
  overrides: Partial<CreateUnitOptions> = {},
): StoreApi<UnitStore> {
  return createTestStore({
    techBase: TechBase.INNER_SPHERE,
    ...overrides,
  });
}

/**
 * Create a Clan test store
 */
export function createClanTestStore(
  overrides: Partial<CreateUnitOptions> = {},
): StoreApi<UnitStore> {
  return createTestStore({
    techBase: TechBase.CLAN,
    ...overrides,
  });
}

// =============================================================================
// Component Tech Bases Helpers
// =============================================================================

/**
 * Create Inner Sphere component tech bases
 */
export function createISComponentTechBases(): IComponentTechBases {
  return createDefaultComponentTechBases(TechBase.INNER_SPHERE);
}

/**
 * Create Clan component tech bases
 */
export function createClanComponentTechBases(): IComponentTechBases {
  return createDefaultComponentTechBases(TechBase.CLAN);
}

// =============================================================================
// Component Selections Helpers
// =============================================================================

/**
 * Create default IS component selections
 */
export function createISComponentSelections(
  tonnage: number = 50,
): IComponentSelections {
  return {
    engineType: EngineType.STANDARD,
    engineRating: tonnage * 4, // Walk 4
    gyroType: GyroType.STANDARD,
    internalStructureType: InternalStructureType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    armorType: ArmorTypeEnum.STANDARD,
  };
}

/**
 * Create IS component selections with XL engine
 */
export function createISXLComponentSelections(
  tonnage: number = 50,
): IComponentSelections {
  return {
    ...createISComponentSelections(tonnage),
    engineType: EngineType.XL_IS,
    heatSinkType: HeatSinkType.DOUBLE_IS,
    internalStructureType: InternalStructureType.ENDO_STEEL_IS,
    armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
  };
}

/**
 * Create Clan component selections
 */
export function createClanComponentSelections(
  tonnage: number = 50,
): IComponentSelections {
  return {
    engineType: EngineType.XL_CLAN,
    engineRating: tonnage * 4, // Walk 4
    gyroType: GyroType.STANDARD,
    internalStructureType: InternalStructureType.ENDO_STEEL_CLAN,
    cockpitType: CockpitType.STANDARD,
    heatSinkType: HeatSinkType.DOUBLE_CLAN,
    heatSinkCount: 10,
    armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
  };
}

// =============================================================================
// Assertion Helpers
// =============================================================================

/**
 * Assert all component tech bases match expected tech base
 */
export function expectAllComponentTechBases(
  componentTechBases: IComponentTechBases,
  expectedTechBase: TechBase,
): void {
  expect(componentTechBases.chassis).toBe(expectedTechBase);
  expect(componentTechBases.gyro).toBe(expectedTechBase);
  expect(componentTechBases.engine).toBe(expectedTechBase);
  expect(componentTechBases.heatsink).toBe(expectedTechBase);
  expect(componentTechBases.targeting).toBe(expectedTechBase);
  expect(componentTechBases.myomer).toBe(expectedTechBase);
  expect(componentTechBases.movement).toBe(expectedTechBase);
  expect(componentTechBases.armor).toBe(expectedTechBase);
}

/**
 * Assert store state has expected tech base mode
 */
export function expectTechBaseMode(
  store: StoreApi<UnitStore>,
  expectedMode: TechBaseMode,
): void {
  expect(store.getState().techBaseMode).toBe(expectedMode);
}
