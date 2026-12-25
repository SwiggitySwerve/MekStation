/**
 * Infantry Store Registry
 *
 * Manages all active infantry store instances.
 * Parallels vehicleStoreRegistry.ts for Combat Vehicles.
 */

import { StoreApi } from 'zustand';

import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import {
  InfantryStore,
  InfantryState,
  createDefaultInfantryState,
  CreateInfantryOptions,
} from '@/unit-editor/infantryState';
import { logger } from '@/utils/logger';

import {
  createInfantryStore,
  createNewInfantryStore,
} from './useInfantryStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

const infantryRegistry = createStoreRegistry<
  InfantryStore,
  InfantryState,
  CreateInfantryOptions
>({
  storageKeyPrefix: DRAFT_PREFIX.infantry,
  registryName: 'InfantryStoreRegistry',
  createStore: createInfantryStore,
  createNewStore: createNewInfantryStore,
  createDefaultState: (options, id) =>
    createDefaultInfantryState({ ...options, id }),
  getIdFromState: (state) => state.id,
});

export function getInfantryStore(
  infantryId: string,
): StoreApi<InfantryStore> | undefined {
  return infantryRegistry.get(infantryId);
}

export function createAndRegisterInfantry(
  options: CreateInfantryOptions,
): StoreApi<InfantryStore> {
  return infantryRegistry.createAndRegister(options);
}

export function registerInfantryStore(store: StoreApi<InfantryStore>): void {
  infantryRegistry.register(store);
}

export function hydrateOrCreateInfantry(
  infantryId: string,
  fallbackOptions: CreateInfantryOptions,
): StoreApi<InfantryStore> {
  return infantryRegistry.hydrateOrCreate(infantryId, fallbackOptions);
}

export function unregisterInfantryStore(infantryId: string): boolean {
  return infantryRegistry.unregister(infantryId);
}

export function clearAllInfantryStores(clearStorage = false): void {
  infantryRegistry.clearAll(clearStorage);
}

export function createInfantryFromFullState(
  state: InfantryState,
): StoreApi<InfantryStore> {
  const validId = infantryRegistry.ensureValidId(
    state.id,
    'createInfantryFromFullState',
  );

  const existing = infantryRegistry.get(validId);
  if (existing) {
    logger.warn(`Infantry store ${validId} already exists, returning existing`);
    return existing;
  }

  const store = createInfantryStore({
    ...state,
    id: validId,
  });
  infantryRegistry.register(store);
  store.setState({ lastModifiedAt: Date.now() });
  return store;
}
