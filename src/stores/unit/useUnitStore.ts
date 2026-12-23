/**
 * Unit Store Factory (Composition Shell)
 *
 * Creates isolated Zustand stores for individual units by composing
 * domain-specific action slices: armor, equipment, structure, tech base.
 *
 * Each unit gets its own store instance with independent persistence.
 *
 * @spec openspec/specs/unit-store-architecture/spec.md
 */

import { createContext, useContext } from 'react';
import { create, StoreApi, useStore } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { getEditableUnitSnapshot } from '@/stores/unit/unitEditSnapshot';
import { withUnitLibraryReceipt } from '@/stores/unitDraftPersistence';
import {
  UnitState,
  UnitStore,
  CreateUnitOptions,
  createDefaultUnitState,
} from '@/stores/unitState';
import { pickPersistedUnitIdentityWithClanName } from '@/stores/unitStoreIdentityActions';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { cloneSerializedStructure } from '@/utils/serialization/structureMetadata';

import { mergeUnitDraftState } from './mergeUnitDraftState';
import { wrapUnitEditActions } from './unitEditHistory';
import { createArmorSlice } from './useUnitArmorStore';
import { createCrewSlice } from './useUnitCrewStore';
import { createEquipmentSlice } from './useUnitEquipmentStore';
import { createFluffSlice } from './useUnitFluffStore';
import { createStructureSlice } from './useUnitStructureStore';
import { createTechBaseSlice } from './useUnitTechBaseStore';

export type { UnitStore } from '@/stores/unitState';

function pickPersistedUnitState(state: UnitStore): UnitState {
  return {
    ...getEditableUnitSnapshot(state),
    ...pickPersistedUnitIdentityWithClanName(state),
    sourceDefinition: state.sourceDefinition,
    bvContext: state.bvContext,
    unrecoveredCriticalSlots: state.unrecoveredCriticalSlots,
    failedEquipment:
      state.failedEquipment && state.failedEquipment.length > 0
        ? state.failedEquipment
        : undefined,
    librarySave: state.librarySave,
    isModified: state.isModified,
    createdAt: state.createdAt,
    lastModifiedAt: state.lastModifiedAt,
  };
}

function unitStorePersistOptions(initialState: UnitState) {
  return {
    name: `megamek-unit-${initialState.id}`,
    storage: createJSONStorage(() => clientSafeStorage),
    skipHydration: true,
    partialize: withUnitLibraryReceipt(pickPersistedUnitState),
    merge: (persisted: unknown, current: UnitStore): UnitStore =>
      mergeUnitDraftState(current, (persisted ?? {}) as Partial<UnitState>),
  };
}

/**
 * Create an isolated Zustand store for a single unit.
 *
 * Composes action slices from sub-stores:
 * - Armor: allocation, auto-allocate, maximize, clear
 * - Equipment: add/remove/mount, targeting computer sync
 * - Structure: engine, gyro, heat sinks, jump jets (with cascade/displacement)
 * - Tech Base: mode switching, component tech bases, selection memory
 */
export function createUnitStore(initialState: UnitState): StoreApi<UnitStore> {
  const store: StoreApi<UnitStore> = create<UnitStore>()(
    persist(
      (set, get) => ({
        // Spread initial state
        ...initialState,
        ...(initialState.frankenStructure !== undefined
          ? {
              frankenStructure: cloneSerializedStructure(
                initialState.frankenStructure,
              ),
            }
          : {}),
        ...(initialState.failedEquipment !== undefined
          ? { failedEquipment: [...initialState.failedEquipment] }
          : {}),

        // Compose action slices
        ...wrapUnitEditActions(
          {
            ...createArmorSlice(set, get),
            ...createEquipmentSlice(set, get),
            ...createCrewSlice(set, get),
            ...createFluffSlice(set),
            ...createStructureSlice(set, get),
            ...createTechBaseSlice(set, get),
          },
          () => store,
        ),
      }),
      unitStorePersistOptions(initialState),
    ),
  );
  return store;
}

export function createNewUnitStore(
  options: CreateUnitOptions,
): StoreApi<UnitStore> {
  const initialState = createDefaultUnitState(options);
  return createUnitStore(initialState);
}

// =============================================================================
// React Context
// =============================================================================

export const UnitStoreContext = createContext<StoreApi<UnitStore> | null>(null);

export function useUnitStore<T>(selector: (state: UnitStore) => T): T {
  const store = useContext(UnitStoreContext);

  if (!store) {
    throw new Error(
      'useUnitStore must be used within a UnitStoreProvider. ' +
        'Wrap your component tree with <UnitStoreProvider>.',
    );
  }

  return useStore(store, selector);
}

export function useUnitStoreApi(): StoreApi<UnitStore> {
  const store = useContext(UnitStoreContext);

  if (!store) {
    throw new Error('useUnitStoreApi must be used within a UnitStoreProvider.');
  }

  return store;
}
