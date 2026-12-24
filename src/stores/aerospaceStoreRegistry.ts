/**
 * Aerospace Store Registry
 *
 * Manages all active aerospace store instances.
 * Parallels vehicleStoreRegistry.ts for Combat Vehicles.
 */

import { StoreApi } from 'zustand';

import { aerospaceStructuralIntegrity } from '@/services/conversion/BlkParserService.helpers';
import { pickUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  AerospaceStore,
  AerospaceState,
  aerospaceEngineTypeForEngine,
  createDefaultAerospaceState,
  CreateAerospaceOptions,
} from '@/unit-editor/aerospaceState';
import {
  calculateFuelPoints,
  FUEL_POINTS_PER_TON,
} from '@/utils/construction/aerospace/fuelCalculations';
import { logger } from '@/utils/logger';
import { carriedQuirkFacts } from '@/utils/serialization/designQuirks';

import {
  createAerospaceStore,
  createNewAerospaceStore,
} from './useAerospaceStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function resolveRecordedAerospaceEngineType(
  savedState: Partial<AerospaceState>,
): AerospaceEngineType | undefined {
  if (
    savedState.aerospaceEngineType !== undefined &&
    Object.prototype.hasOwnProperty.call(
      FUEL_POINTS_PER_TON,
      savedState.aerospaceEngineType,
    )
  ) {
    return savedState.aerospaceEngineType;
  }
  if (savedState.engineType !== undefined) {
    const derived = aerospaceEngineTypeForEngine(savedState.engineType);
    if (
      derived !== undefined &&
      Object.prototype.hasOwnProperty.call(FUEL_POINTS_PER_TON, derived)
    ) {
      return derived;
    }
  }
  return undefined;
}

/**
 * Resolve persisted FixedWingSupport `fuelPoints` without letting merge defaults
 * supply phantom points:
 * - Explicit finite non-negative `savedState.fuelPoints` (including `0`) wins verbatim.
 * - Legacy FWS drafts without `fuelPoints` encoded fighter-rate `fuelTons`; recover
 *   exact points via `calculateFuelPoints` and the draft's recorded engine type.
 * - Missing fuel fields or missing recorded engine resolve to `0`, never `defaultState`.
 */
function resolveRestoredFwsFuelPoints(
  savedState: Partial<AerospaceState>,
): number {
  if (isNonNegativeFiniteNumber(savedState.fuelPoints)) {
    return savedState.fuelPoints;
  }
  if (
    !isNonNegativeFiniteNumber(savedState.fuelTons) ||
    savedState.fuelTons === 0
  ) {
    return 0;
  }
  const recordedEngine = resolveRecordedAerospaceEngineType(savedState);
  if (recordedEngine === undefined) {
    return 0;
  }
  const recovered = calculateFuelPoints(savedState.fuelTons, recordedEngine);
  return isNonNegativeFiniteNumber(recovered) ? recovered : 0;
}

export function mergeAerospaceDraftState(
  defaultState: AerospaceState,
  savedState: Partial<AerospaceState>,
  id: string,
): AerospaceState {
  const merged: AerospaceState = {
    ...defaultState,
    ...savedState,
    id,
  };
  if (merged.isFixedWingSupport !== true) {
    return merged;
  }
  return {
    ...merged,
    fuelTons: isNonNegativeFiniteNumber(savedState.fuelTons)
      ? savedState.fuelTons
      : 0,
    fuelPoints: resolveRestoredFwsFuelPoints(savedState),
  };
}

const aerospaceRegistry = createStoreRegistry<
  AerospaceStore,
  AerospaceState,
  CreateAerospaceOptions
>({
  storageKeyPrefix: 'megamek-aerospace',
  registryName: 'AerospaceStoreRegistry',
  createStore: createAerospaceStore,
  createNewStore: createNewAerospaceStore,
  createDefaultState: (options, id) =>
    createDefaultAerospaceState({ ...options, id }),
  getIdFromState: (state) => state.id,
  mergeState: mergeAerospaceDraftState,
});

export function getAerospaceStore(
  aerospaceId: string,
): StoreApi<AerospaceStore> | undefined {
  return aerospaceRegistry.get(aerospaceId);
}

export function hasAerospaceStore(aerospaceId: string): boolean {
  return aerospaceRegistry.has(aerospaceId);
}

export function getAllAerospaceIds(): string[] {
  return aerospaceRegistry.getAllIds();
}

export function getAerospaceStoreCount(): number {
  return aerospaceRegistry.getCount();
}

export function createAndRegisterAerospace(
  options: CreateAerospaceOptions,
): StoreApi<AerospaceStore> {
  return aerospaceRegistry.createAndRegister(options);
}

export function registerAerospaceStore(store: StoreApi<AerospaceStore>): void {
  aerospaceRegistry.register(store);
}

export function hydrateOrCreateAerospace(
  aerospaceId: string,
  fallbackOptions: CreateAerospaceOptions,
): StoreApi<AerospaceStore> {
  return aerospaceRegistry.hydrateOrCreate(aerospaceId, fallbackOptions);
}

export function unregisterAerospaceStore(aerospaceId: string): boolean {
  return aerospaceRegistry.unregister(aerospaceId);
}

export function deleteAerospace(aerospaceId: string): boolean {
  return aerospaceRegistry.delete(aerospaceId);
}

export function clearAllAerospaceStores(clearStorage = false): void {
  aerospaceRegistry.clearAll(clearStorage);
}

export function buildDuplicateAerospaceState(
  sourceState: AerospaceState,
  newName?: string,
): AerospaceState {
  const isSmallCraft =
    sourceState.aerospaceSubType === AerospaceSubType.SMALL_CRAFT;
  const newState = createDefaultAerospaceState({
    name: newName ?? `${sourceState.name} (Copy)`,
    tonnage: sourceState.tonnage,
    techBase: sourceState.techBase,
    isConventional: sourceState.unitType === UnitType.CONVENTIONAL_FIGHTER,
    isSmallCraft,
    isFixedWingSupport: sourceState.isFixedWingSupport,
  });

  return {
    ...newState,
    ...pickUnitTechBaseIdentity(sourceState),
    year: sourceState.year,
    sourcePublication: sourceState.sourcePublication,
    rulesLevel: sourceState.rulesLevel,
    isFixedWingSupport: sourceState.isFixedWingSupport,
    ...(sourceState.structuralTechRating !== undefined
      ? { structuralTechRating: sourceState.structuralTechRating }
      : {}),
    ...(sourceState.engineTechRating !== undefined
      ? { engineTechRating: sourceState.engineTechRating }
      : {}),
    ...(sourceState.armorTechRating !== undefined
      ? { armorTechRating: sourceState.armorTechRating }
      : {}),
    ...(sourceState.baseChassisFireConWeight !== undefined
      ? { baseChassisFireConWeight: sourceState.baseChassisFireConWeight }
      : {}),
    ...(sourceState.omniPodHeatSinks !== undefined
      ? { omniPodHeatSinks: sourceState.omniPodHeatSinks }
      : {}),
    ...(sourceState.vstol !== undefined ? { vstol: sourceState.vstol } : {}),
    ...(sourceState.originalBuildYear !== undefined
      ? { originalBuildYear: sourceState.originalBuildYear }
      : {}),
    ...(sourceState.designType !== undefined
      ? { designType: sourceState.designType }
      : {}),
    isOmni: sourceState.isOmni,
    // SI follows the copied thrust for fighters and keeps the explicit value
    // for small craft; the defaults above were derived from default thrust.
    structuralIntegrity: aerospaceStructuralIntegrity(sourceState),
    motionType: sourceState.motionType,
    crew: sourceState.crew ? { ...sourceState.crew } : null,
    ...(sourceState.bays !== undefined
      ? { bays: sourceState.bays.map((bay) => ({ ...bay })) }
      : {}),
    ...(sourceState.transporters !== undefined
      ? { transporters: [...sourceState.transporters] }
      : {}),
    ...(sourceState.lifeBoats !== undefined
      ? { lifeBoats: sourceState.lifeBoats }
      : {}),
    ...(sourceState.escapePods !== undefined
      ? { escapePods: sourceState.escapePods }
      : {}),
    engineType: sourceState.engineType,
    aerospaceEngineType:
      sourceState.aerospaceEngineType ??
      aerospaceEngineTypeForEngine(sourceState.engineType),
    engineRating: sourceState.engineRating,
    safeThrust: sourceState.safeThrust,
    fuelTons: sourceState.fuelTons,
    fuelPoints: sourceState.fuelPoints,
    cockpitType: sourceState.cockpitType,
    armorType: sourceState.armorType,
    ...(sourceState.smallCraftArmorType !== undefined
      ? { smallCraftArmorType: sourceState.smallCraftArmorType }
      : {}),
    ...(sourceState.smallCraftArmorTechBase !== undefined
      ? { smallCraftArmorTechBase: sourceState.smallCraftArmorTechBase }
      : {}),
    ...(sourceState.armorTypeByArc !== undefined
      ? { armorTypeByArc: { ...sourceState.armorTypeByArc } }
      : {}),
    ...(sourceState.usesBarArmor !== undefined
      ? { usesBarArmor: sourceState.usesBarArmor }
      : {}),
    ...(sourceState.barRating !== undefined
      ? { barRating: sourceState.barRating }
      : {}),
    ...(sourceState.barMaterialRating !== undefined
      ? { barMaterialRating: sourceState.barMaterialRating }
      : {}),
    armorTonnage: sourceState.armorTonnage,
    armorAllocation: { ...sourceState.armorAllocation },
    heatSinks: sourceState.heatSinks,
    doubleHeatSinks: sourceState.doubleHeatSinks,
    hasBombBay: sourceState.hasBombBay,
    bombCapacity: sourceState.bombCapacity,
    hasReinforcedCockpit: sourceState.hasReinforcedCockpit,
    hasEjectionSeat: sourceState.hasEjectionSeat,
    equipment: sourceState.equipment.map((mount) => ({ ...mount })),
    ...carriedQuirkFacts(sourceState),
  };
}

export function duplicateAerospace(
  sourceAerospaceId: string,
  newName?: string,
): StoreApi<AerospaceStore> | null {
  const sourceStore = aerospaceRegistry.get(sourceAerospaceId);
  if (!sourceStore) {
    return null;
  }

  const mergedState = buildDuplicateAerospaceState(
    sourceStore.getState(),
    newName,
  );
  const store = createAerospaceStore(mergedState);
  aerospaceRegistry.register(store);
  return store;
}

export function createAerospaceFromFullState(
  state: AerospaceState,
): StoreApi<AerospaceStore> {
  const validId = aerospaceRegistry.ensureValidId(
    state.id,
    'createAerospaceFromFullState',
  );

  const existing = aerospaceRegistry.get(validId);
  if (existing) {
    logger.warn(
      `Aerospace store ${validId} already exists, returning existing`,
    );
    return existing;
  }

  const store = createAerospaceStore({
    ...state,
    id: validId,
  });
  aerospaceRegistry.register(store);
  store.setState({ lastModifiedAt: Date.now() });
  return store;
}
