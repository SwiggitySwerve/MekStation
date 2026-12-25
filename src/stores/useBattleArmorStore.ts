import { createContext, useContext } from 'react';
/**
 * Battle Armor Store Factory
 *
 * Creates isolated Zustand stores for individual Battle Armor units.
 * Each BA has its own store instance with independent persistence.
 */
import { create, StoreApi, useStore } from 'zustand';
import { persist } from 'zustand/middleware';

import { createUnitStorePersistOptions } from '@/stores/unitStorePersistOptions';
import {
  BattleArmorState,
  BattleArmorStore,
  CreateBattleArmorOptions,
  createDefaultBattleArmorState,
} from '@/unit-editor/battleArmorState';
import {
  pickPersistedBattleArmorState,
  withUnitLibraryReceipt,
} from '@/unit-editor/unitDraftPersistence';
import {
  createUnitIdentityActions,
  modificationPatch,
} from '@/unit-editor/unitStoreIdentityActions';
import { calculateBattleArmorBVFromState } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import {
  battleArmorPatchAffectsSuitMass,
  deriveBattleArmorSuitMassFromState,
} from '@/utils/construction/battlearmor/suitMass';
import {
  createSmallUnitQuirkActions,
  weaponQuirksAfterMounts,
} from '@/utils/serialization/smallUnitQuirks';

import {
  createBattleArmorCoreActions,
  createBattleArmorEquipmentActions,
} from './useBattleArmorStore.actions';

// Re-export types for convenience
export type { BattleArmorStore } from '@/unit-editor/battleArmorState';

// =============================================================================
// Store Factory
// =============================================================================

/**
 * Create an isolated Zustand store for a single Battle Armor unit
 */
export function createBattleArmorStore(
  initialState: BattleArmorState,
): StoreApi<BattleArmorStore> {
  // Seed the initial BV breakdown from the initial inputs so the store is
  // born consistent — tests and UI code can read `state.bvBreakdown`
  // immediately after construction.
  const seededInitial: BattleArmorState = {
    ...initialState,
    bvBreakdown: calculateBattleArmorBVFromState(initialState),
  };

  return create<BattleArmorStore>()(
    persist(
      (rawSet, _get) => {
        // Every mutation re-derives `bvBreakdown` (and live per-suit mass when
        // construction inputs change) so consumers never see stale BV or stale
        // suit mass after editing armor, weapons, manipulators, class, etc.
        const set: typeof rawSet = (partial, replace) => {
          const applyAndDerive = (
            state: BattleArmorStore,
          ): BattleArmorStore => {
            const patch =
              typeof partial === 'function'
                ? (
                    partial as (
                      s: BattleArmorStore,
                    ) => BattleArmorStore | Partial<BattleArmorStore>
                  )(state)
                : partial;
            const merged = {
              ...state,
              ...patch,
              ...(patch.equipment && patch.equipment !== state.equipment
                ? weaponQuirksAfterMounts(state, patch.equipment)
                : {}),
            } as BattleArmorStore;
            const weightPerTrooper = battleArmorPatchAffectsSuitMass(patch)
              ? deriveBattleArmorSuitMassFromState(merged).perSuitMassKg
              : merged.weightPerTrooper;
            return {
              ...merged,
              weightPerTrooper,
              bvBreakdown: calculateBattleArmorBVFromState(merged),
            };
          };
          // `replace: true` is unused by our actions (they all pass partials)
          // but we preserve the signature for safety.
          if (replace === true) {
            rawSet(partial as BattleArmorStore, true);
            return;
          }
          rawSet((state) => applyAndDerive(state));
        };

        return {
          // Spread initial state
          ...seededInitial,

          ...createUnitIdentityActions<BattleArmorStore>(set),
          ...createSmallUnitQuirkActions<BattleArmorStore>(set),
          ...createBattleArmorCoreActions(set),
          ...createBattleArmorEquipmentActions(set),

          // =================================================================
          // Metadata Actions
          // =================================================================

          markModified: (modified = true) => set(modificationPatch(modified)),
        };
      },
      createUnitStorePersistOptions(
        `megamek-battlearmor-${initialState.id}`,
        withUnitLibraryReceipt((state: BattleArmorStore) =>
          pickPersistedBattleArmorState(state),
        ),
      ),
    ),
  );
}

/**
 * Create a new Battle Armor store from options
 */
export function createNewBattleArmorStore(
  options: CreateBattleArmorOptions,
): StoreApi<BattleArmorStore> {
  const initialState = createDefaultBattleArmorState(options);
  return createBattleArmorStore(initialState);
}

// =============================================================================
// React Context
// =============================================================================

/**
 * Context for providing the active Battle Armor's store
 */
export const BattleArmorStoreContext =
  createContext<StoreApi<BattleArmorStore> | null>(null);

/**
 * Hook to access the Battle Armor store from context
 */
export function useBattleArmorStore<T>(
  selector: (state: BattleArmorStore) => T,
): T {
  const store = useContext(BattleArmorStoreContext);

  if (!store) {
    throw new Error(
      'useBattleArmorStore must be used within a BattleArmorStoreProvider. ' +
        'Wrap your component tree with <BattleArmorStoreContext.Provider>.',
    );
  }

  return useStore(store, selector);
}

/**
 * Hook to get the entire Battle Armor store API
 */
export function useBattleArmorStoreApi(): StoreApi<BattleArmorStore> {
  const store = useContext(BattleArmorStoreContext);

  if (!store) {
    throw new Error(
      'useBattleArmorStoreApi must be used within a BattleArmorStoreProvider.',
    );
  }

  return store;
}
