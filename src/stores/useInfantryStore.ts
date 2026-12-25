import { createContext, useContext } from 'react';
/**
 * Infantry Store Factory
 *
 * Creates isolated Zustand stores for individual Infantry platoons.
 * Each platoon has its own store instance with independent persistence.
 */
import { create, StoreApi, useStore } from 'zustand';
import { persist } from 'zustand/middleware';

import { createUnitStorePersistOptions } from '@/stores/unitStorePersistOptions';
import {
  InfantryMotive,
  IPlatoonComposition,
  IInfantryFieldGun,
} from '@/types/unit/InfantryInterfaces';
import {
  InfantryState,
  InfantryStore,
  CreateInfantryOptions,
  createDefaultInfantryState,
  infantryStateBVForDisplay,
  normalizeInfantryState,
} from '@/unit-editor/infantryState';
import {
  buildInfantryAntiMechPatch,
  buildInfantryArmorKitPatch,
  buildInfantryAugmentedPatch,
  buildInfantryBeastMountPatch,
  buildInfantryDamageDivisorPatch,
  buildInfantryMotionTypePatch,
  buildInfantryMotivePatch,
  buildInfantrySpecializationPatch,
} from '@/unit-editor/infantryStatePatches';
import {
  pickPersistedInfantryState,
  withUnitLibraryReceipt,
} from '@/unit-editor/unitDraftPersistence';
import { createUnitIdentityActions } from '@/unit-editor/unitStoreIdentityActions';
import { normalizeInfantryFieldGun } from '@/utils/construction/infantry';
import { removeMountedInstallationRow } from '@/utils/construction/infantry/infantrySourceMounts';
import { createSmallUnitQuirkActions } from '@/utils/serialization/smallUnitQuirks';

// Re-export types for convenience
export type { InfantryStore } from '@/unit-editor/infantryState';

// =============================================================================
// Store Factory
// =============================================================================

/**
 * Create an isolated Zustand store for a single Infantry platoon
 */
export function createInfantryStore(
  initialState: InfantryState,
): StoreApi<InfantryStore> {
  // Compute the initial bvBreakdown so consumers have a value before the
  // first BV-affecting action fires. A breakdown carried in (an import, a
  // draft) is recomputed, never trusted.
  const normalizedInitialState = normalizeInfantryState(initialState);
  const seededState: InfantryState = {
    ...normalizedInitialState,
    ...infantryStateBVForDisplay(normalizedInitialState),
  };

  return create<InfantryStore>()(
    persist(
      (set, _get) => {
        /**
         * Apply a state patch and recompute `bvBreakdown` from the resulting
         * state. Used by every action whose output could change BV (motive,
         * composition, weapons, armor, anti-mech, field guns). Identity-only
         * setters (name, chassis, etc.) continue to call `set` directly.
         */
        const setWithBV = (
          updater:
            | Partial<InfantryStore>
            | ((state: InfantryStore) => Partial<InfantryStore>),
        ): void => {
          set((state) => {
            const patch =
              typeof updater === 'function' ? updater(state) : updater;
            const nextCore: InfantryState = {
              ...state,
              ...patch,
            };
            return {
              ...patch,
              ...infantryStateBVForDisplay(nextCore),
            } as Partial<InfantryStore>;
          });
        };

        return {
          // Spread initial state (with seeded bvBreakdown)
          ...seededState,

          // =================================================================
          // Identity Actions
          // =================================================================

          ...createUnitIdentityActions<InfantryStore>(set),
          ...createSmallUnitQuirkActions<InfantryStore>(set),

          // =================================================================
          // Classification Actions
          // =================================================================

          setTechBase: (techBase) =>
            set({
              techBase,
              techBaseMode: undefined,
              chassisTechBase: undefined,
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          // =================================================================
          // Platoon Actions
          // =================================================================

          setSquadSize: (squadSize) => {
            const clamped = Math.max(1, Math.min(10, squadSize));
            setWithBV((state) => ({
              squadSize: clamped,
              // Composition drives BV — mirror squadSize into composition.
              platoonComposition: {
                ...state.platoonComposition,
                troopersPerSquad: clamped,
              },
              isModified: true,
              lastModifiedAt: Date.now(),
            }));
          },

          setNumberOfSquads: (numberOfSquads) => {
            const clamped = Math.max(1, Math.min(10, numberOfSquads));
            setWithBV((state) => ({
              numberOfSquads: clamped,
              platoonComposition: {
                ...state.platoonComposition,
                squads: clamped,
              },
              isModified: true,
              lastModifiedAt: Date.now(),
            }));
          },

          setMotionType: (motionType) =>
            setWithBV((state) =>
              buildInfantryMotionTypePatch(state, motionType),
            ),

          setBeastMount: (beastMount) =>
            setWithBV((state) =>
              buildInfantryBeastMountPatch(state, beastMount),
            ),

          setGroundMP: (groundMP) =>
            setWithBV({
              groundMP: Math.max(0, groundMP),
              manualMPOverride: true,
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          setJumpMP: (jumpMP) =>
            setWithBV({
              jumpMP: Math.max(0, jumpMP),
              manualMPOverride: true,
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          // -----------------------------------------------------------------
          // Infantry Motive / Composition Actions
          // -----------------------------------------------------------------

          setInfantryMotive: (motive: InfantryMotive) =>
            setWithBV((state) => buildInfantryMotivePatch(state, motive)),

          setPlatoonComposition: (comp: IPlatoonComposition) =>
            setWithBV({
              platoonComposition: comp,
              squadSize: comp.troopersPerSquad,
              numberOfSquads: comp.squads,
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          setFieldGunAmmo: (idx: number, rounds: number) =>
            setWithBV((state) => {
              if (idx < 0 || idx >= state.fieldGuns.length) return {};
              const updated = state.fieldGuns.map((g, i) =>
                i === idx ? { ...g, ammoRounds: Math.max(0, rounds) } : g,
              );
              return {
                fieldGuns: updated,
                isModified: true,
                lastModifiedAt: Date.now(),
              };
            }),

          // =================================================================
          // Weapon Actions
          // =================================================================

          setPrimaryWeapon: (primaryWeapon, primaryWeaponId) =>
            setWithBV({
              primaryWeapon,
              primaryWeaponId,
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          setSecondaryWeapon: (secondaryWeapon, secondaryWeaponId) =>
            setWithBV((state) => ({
              secondaryWeapon,
              secondaryWeaponId: secondaryWeapon
                ? secondaryWeaponId
                : undefined,
              secondaryWeaponCount: secondaryWeapon
                ? state.secondaryWeaponCount
                : 0,
              isModified: true,
              lastModifiedAt: Date.now(),
            })),

          setSecondaryWeaponCount: (secondaryWeaponCount) =>
            setWithBV({
              secondaryWeaponCount: Math.max(0, secondaryWeaponCount),
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          // =================================================================
          // Protection Actions
          // =================================================================

          setArmorKit: (armorKit) =>
            setWithBV((state) => buildInfantryArmorKitPatch(state, armorKit)),

          setDamageDivisor: (damageDivisor) =>
            setWithBV((state) =>
              buildInfantryDamageDivisorPatch(state, damageDivisor),
            ),

          // =================================================================
          // Specialization Actions
          // =================================================================

          setSpecialization: (specialization) =>
            setWithBV((state) =>
              buildInfantrySpecializationPatch(state, specialization),
            ),

          setAntiMechTraining: (hasAntiMechTraining) =>
            setWithBV((state) =>
              buildInfantryAntiMechPatch(state, hasAntiMechTraining),
            ),

          setAugmented: (isAugmented, augmentationType) =>
            setWithBV((state) =>
              buildInfantryAugmentedPatch(state, isAugmented, augmentationType),
            ),

          // =================================================================
          // Field Gun Actions
          // =================================================================

          addFieldGun: (gun: IInfantryFieldGun) =>
            setWithBV((state) => ({
              fieldGuns: [
                ...state.fieldGuns.map(normalizeInfantryFieldGun),
                {
                  ...normalizeInfantryFieldGun(gun),
                  assignmentId: undefined,
                  sourceRow: null,
                },
              ],
              isModified: true,
              lastModifiedAt: Date.now(),
            })),

          removeFieldGun: (equipmentId: string) =>
            setWithBV((state) => ({
              fieldGuns: state.fieldGuns.filter(
                (g) => g.equipmentId !== equipmentId,
              ),
              isModified: true,
              lastModifiedAt: Date.now(),
            })),

          removeFieldGunAssignment: (assignmentId: string) =>
            setWithBV((state) => ({
              fieldGuns: state.fieldGuns.filter(
                (g) => g.assignmentId !== assignmentId,
              ),
              isModified: true,
              lastModifiedAt: Date.now(),
            })),

          removeMountedInstallation: (id: string) =>
            setWithBV((state) => {
              if (state.mountedInstallations === undefined) {
                throw new TypeError(
                  `Missing infantry installation assignment "${id}"`,
                );
              }
              const nextInstallations = removeMountedInstallationRow(
                state.mountedInstallations,
                id,
              );
              return {
                mountedInstallations: nextInstallations,
                fieldGuns: state.fieldGuns.filter((g) => g.assignmentId !== id),
                isModified: true,
                lastModifiedAt: Date.now(),
              };
            }),

          clearFieldGuns: () =>
            setWithBV({
              fieldGuns: [],
              isModified: true,
              lastModifiedAt: Date.now(),
            }),

          // =================================================================
          // Metadata Actions
          // =================================================================

          markModified: (modified = true) =>
            set({
              isModified: modified,
              lastModifiedAt: Date.now(),
            }),
        };
      },
      createUnitStorePersistOptions(
        `megamek-infantry-${initialState.id}`,
        withUnitLibraryReceipt((state: InfantryStore) =>
          pickPersistedInfantryState(state),
        ),
      ),
    ),
  );
}

/**
 * Create a new Infantry store from options
 */
export function createNewInfantryStore(
  options: CreateInfantryOptions,
): StoreApi<InfantryStore> {
  const initialState = createDefaultInfantryState(options);
  return createInfantryStore(initialState);
}

// =============================================================================
// React Context
// =============================================================================

/**
 * Context for providing the active Infantry's store
 */
export const InfantryStoreContext =
  createContext<StoreApi<InfantryStore> | null>(null);

/**
 * Hook to access the Infantry store from context
 */
export function useInfantryStore<T>(selector: (state: InfantryStore) => T): T {
  const store = useContext(InfantryStoreContext);

  if (!store) {
    throw new Error(
      'useInfantryStore must be used within an InfantryStoreProvider. ' +
        'Wrap your component tree with <InfantryStoreContext.Provider>.',
    );
  }

  return useStore(store, selector);
}

/**
 * Hook to get the entire Infantry store API
 */
export function useInfantryStoreApi(): StoreApi<InfantryStore> {
  const store = useContext(InfantryStoreContext);

  if (!store) {
    throw new Error(
      'useInfantryStoreApi must be used within an InfantryStoreProvider.',
    );
  }

  return store;
}
