/**
 * Vehicle Store Registry
 *
 * Manages all active vehicle store instances.
 * Parallels unitStoreRegistry.ts for BattleMechs.
 */

import { StoreApi } from 'zustand';

import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import {
  VehicleStore,
  VehicleState,
  createDefaultVehicleState,
  CreateVehicleOptions,
} from '@/unit-editor/vehicleState';
import { logger } from '@/utils/logger';

import { createVehicleStore, createNewVehicleStore } from './useVehicleStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

const vehicleRegistry = createStoreRegistry<
  VehicleStore,
  VehicleState,
  CreateVehicleOptions
>({
  storageKeyPrefix: DRAFT_PREFIX.vehicle,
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
});

export function getVehicleStore(
  vehicleId: string,
): StoreApi<VehicleStore> | undefined {
  return vehicleRegistry.get(vehicleId);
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

export function clearAllVehicleStores(clearStorage = false): void {
  vehicleRegistry.clearAll(clearStorage);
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
