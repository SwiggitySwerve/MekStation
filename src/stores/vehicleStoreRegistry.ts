/**
 * Vehicle Store Registry
 *
 * Manages all active vehicle store instances.
 * Parallels unitStoreRegistry.ts for BattleMechs.
 */

import { StoreApi } from 'zustand';

import { pickUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
import {
  VehicleStore,
  VehicleState,
  createDefaultVehicleState,
  CreateVehicleOptions,
} from '@/unit-editor/vehicleState';
import { logger } from '@/utils/logger';
import { carriedQuirkFacts } from '@/utils/serialization/designQuirks';

import { createVehicleStore, createNewVehicleStore } from './useVehicleStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

const vehicleRegistry = createStoreRegistry<
  VehicleStore,
  VehicleState,
  CreateVehicleOptions
>({
  storageKeyPrefix: 'megamek-vehicle',
  registryName: 'VehicleStoreRegistry',
  createStore: createVehicleStore,
  createNewStore: createNewVehicleStore,
  createDefaultState: (options, id) =>
    createDefaultVehicleState({ ...options, id }),
  // A missing native control-system tag and an explicit false are distinct.
  // Only a new design should inherit the creation default.
  mergeState: (defaults, saved, id) => ({
    ...defaults,
    ...saved,
    id,
    hasNoControlSystems: saved.hasNoControlSystems,
  }),
  getIdFromState: (state) => state.id,
});

export function getVehicleStore(
  vehicleId: string,
): StoreApi<VehicleStore> | undefined {
  return vehicleRegistry.get(vehicleId);
}

export function hasVehicleStore(vehicleId: string): boolean {
  return vehicleRegistry.has(vehicleId);
}

export function getAllVehicleIds(): string[] {
  return vehicleRegistry.getAllIds();
}

export function getVehicleStoreCount(): number {
  return vehicleRegistry.getCount();
}

export function createAndRegisterVehicle(
  options: CreateVehicleOptions,
): StoreApi<VehicleStore> {
  return vehicleRegistry.createAndRegister(options);
}

export function registerVehicleStore(store: StoreApi<VehicleStore>): void {
  vehicleRegistry.register(store);
}

export function hydrateOrCreateVehicle(
  vehicleId: string,
  fallbackOptions: CreateVehicleOptions,
): StoreApi<VehicleStore> {
  return vehicleRegistry.hydrateOrCreate(vehicleId, fallbackOptions);
}

export function unregisterVehicleStore(vehicleId: string): boolean {
  return vehicleRegistry.unregister(vehicleId);
}

export function deleteVehicle(vehicleId: string): boolean {
  return vehicleRegistry.delete(vehicleId);
}

export function clearAllVehicleStores(clearStorage = false): void {
  vehicleRegistry.clearAll(clearStorage);
}

export function duplicateVehicle(
  sourceVehicleId: string,
  newName?: string,
): StoreApi<VehicleStore> | null {
  const sourceStore = vehicleRegistry.get(sourceVehicleId);
  if (!sourceStore) {
    return null;
  }

  const sourceState = sourceStore.getState();
  const newState = createDefaultVehicleState({
    name: newName ?? `${sourceState.name} (Copy)`,
    tonnage: sourceState.tonnage,
    techBase: sourceState.techBase,
    motionType: sourceState.motionType,
    unitType: sourceState.unitType,
    isOmni: sourceState.isOmni,
    baseChassisTurretWeight: sourceState.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight:
      sourceState.baseChassisSecondaryTurretWeight,
    baseChassisSponsonPintleWeight: sourceState.baseChassisSponsonPintleWeight,
    baseChassisFireConWeight: sourceState.baseChassisFireConWeight,
  });

  const mergedState: VehicleState = {
    ...newState,
    ...pickUnitTechBaseIdentity(sourceState),
    hasNoControlSystems: sourceState.hasNoControlSystems,
    year: sourceState.year,
    sourcePublication: sourceState.sourcePublication,
    rulesLevel: sourceState.rulesLevel,
    engineType: sourceState.engineType,
    engineRating: sourceState.engineRating,
    engineTechRating: sourceState.engineTechRating,
    structuralTechRating: sourceState.structuralTechRating,
    cruiseMP: sourceState.cruiseMP,
    ...(sourceState.jumpMP === undefined ? {} : { jumpMP: sourceState.jumpMP }),
    armorType: sourceState.armorType,
    usesBarArmor: sourceState.usesBarArmor,
    barMaterialRating: sourceState.barMaterialRating,
    barRating: sourceState.barRating,
    armorTechRating: sourceState.armorTechRating,
    armorTonnage: sourceState.armorTonnage,
    armorAllocation: { ...sourceState.armorAllocation },
    ...(sourceState.sourceArmorLocations === undefined
      ? {}
      : { sourceArmorLocations: [...sourceState.sourceArmorLocations] }),
    turret: sourceState.turret ? { ...sourceState.turret } : null,
    secondaryTurret: sourceState.secondaryTurret
      ? { ...sourceState.secondaryTurret }
      : null,
    structureType: sourceState.structureType,
    crewSize: sourceState.crewSize,
    passengerSlots: sourceState.passengerSlots,
    extraCrewSeats: sourceState.extraCrewSeats,
    ...(sourceState.transporters === undefined
      ? {}
      : { transporters: [...sourceState.transporters] }),
    ...(sourceState.fuelTonnage === undefined
      ? {}
      : { fuelTonnage: sourceState.fuelTonnage }),
    ...(sourceState.fuelType === undefined
      ? {}
      : { fuelType: sourceState.fuelType }),
    powerAmpWeight: sourceState.powerAmpWeight,
    equipment: sourceState.equipment.map((mount) => ({
      ...mount,
      ...(mount.sourceIdentity
        ? { sourceIdentity: { ...mount.sourceIdentity } }
        : {}),
      ...(mount.resolutionWarning
        ? { resolutionWarning: { ...mount.resolutionWarning } }
        : {}),
    })),
    hasEnvironmentalSealing: sourceState.hasEnvironmentalSealing,
    hasFlotationHull: sourceState.hasFlotationHull,
    isAmphibious: sourceState.isAmphibious,
    hasTrailerHitch: sourceState.hasTrailerHitch,
    isTrailer: sourceState.isTrailer,
    ...carriedQuirkFacts(sourceState),
  };

  const store = createVehicleStore(mergedState);
  vehicleRegistry.register(store);
  return store;
}

export function createVehicleFromFullState(
  state: VehicleState,
): StoreApi<VehicleStore> {
  const validId = vehicleRegistry.ensureValidId(
    state.id,
    'createVehicleFromFullState',
  );

  const existing = vehicleRegistry.get(validId);
  if (existing) {
    logger.warn(`Vehicle store ${validId} already exists, returning existing`);
    return existing;
  }

  const store = createVehicleStore({
    ...state,
    id: validId,
  });
  vehicleRegistry.register(store);
  store.setState({ lastModifiedAt: Date.now() });
  return store;
}
