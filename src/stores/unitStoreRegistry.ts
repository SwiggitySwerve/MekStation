/**
 * Unit Store Registry
 *
 * Manages all active unit store instances.
 * Provides lookup, creation, and cleanup of unit stores.
 */

import { StoreApi } from 'zustand';

import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import { buildDuplicateUnitState } from '@/stores/unit/duplicateUnitState';
import { mergeUnitDraftState } from '@/stores/unit/mergeUnitDraftState';
import {
  UnitStore,
  UnitState,
  createDefaultUnitState,
  CreateUnitOptions,
} from '@/unit-editor/unitState';
import { logger } from '@/utils/logger';

import { createUnitStore, createNewUnitStore } from './useUnitStore';
import { createStoreRegistry } from './utils/createStoreRegistry';

const unitRegistry = createStoreRegistry<
  UnitStore,
  UnitState,
  CreateUnitOptions
>({
  storageKeyPrefix: DRAFT_PREFIX.unit,
  registryName: 'UnitStoreRegistry',
  createStore: createUnitStore,
  createNewStore: createNewUnitStore,
  createDefaultState: (options, id) =>
    createDefaultUnitState({ ...options, id }),
  mergeState: (defaults, saved, id) => ({
    ...mergeUnitDraftState(defaults, saved),
    id,
  }),
});

export function getUnitStore(unitId: string): StoreApi<UnitStore> | undefined {
  return unitRegistry.get(unitId);
}

export function getAllUnitIds(): string[] {
  return unitRegistry.getAllIds();
}

export function createAndRegisterUnit(
  options: CreateUnitOptions,
): StoreApi<UnitStore> {
  const store = unitRegistry.createAndRegister(options);
  // Persist the initial draft before any editor action is needed.
  store.setState({ lastModifiedAt: store.getState().lastModifiedAt });
  return store;
}

export function registerStore(store: StoreApi<UnitStore>): void {
  unitRegistry.register(store);
}

export function hydrateOrCreateUnit(
  unitId: string,
  fallbackOptions: CreateUnitOptions,
): StoreApi<UnitStore> {
  return unitRegistry.hydrateOrCreate(unitId, fallbackOptions);
}

/** Keeps the localStorage draft. */
export function unregisterStore(unitId: string): boolean {
  return unitRegistry.unregister(unitId);
}

export function clearAllStores(clearStorage = false): void {
  unitRegistry.clearAll(clearStorage);
}

export function duplicateUnit(
  sourceUnitId: string,
  newName?: string,
): StoreApi<UnitStore> | null {
  const sourceStore = unitRegistry.get(sourceUnitId);
  if (!sourceStore) {
    return null;
  }

  const duplicatedState = buildDuplicateUnitState(
    sourceStore.getState(),
    newName,
  );
  const store = createUnitStore(duplicatedState);
  unitRegistry.register(store);
  // Persist the duplicated draft before any editor action is needed.
  store.setState({ lastModifiedAt: duplicatedState.lastModifiedAt });
  return store;
}

/** Registers a unit loaded whole, from canonical JSON or the custom units database. */
export function createUnitFromFullState(state: UnitState): StoreApi<UnitStore> {
  const validId = unitRegistry.ensureValidId(
    state.id,
    'createUnitFromFullState',
  );

  const existing = unitRegistry.get(validId);
  if (existing) {
    logger.warn(`Unit store ${validId} already exists, returning existing`);
    return existing;
  }

  const store = createUnitStore({
    ...state,
    id: validId,
  });
  unitRegistry.register(store);
  // Zustand's persist middleware only saves on set() calls, not on initial
  // creation, so change something to write the draft now.
  store.setState({ lastModifiedAt: Date.now() });
  return store;
}
