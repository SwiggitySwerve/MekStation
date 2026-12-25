import { createContext, useContext } from 'react';
/**
 * Vehicle Store Factory
 *
 * Creates isolated Zustand stores for individual vehicles.
 * Each vehicle has its own store instance with independent persistence.
 * Parallels useUnitStore.ts but for vehicles.
 */
import { create, StoreApi, useStore } from 'zustand';
import { persist } from 'zustand/middleware';

import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import { createUnitStorePersistOptions } from '@/stores/unitStorePersistOptions';
import {
  editSupportArmorType,
  editSupportBarMaterialRating,
  editSupportProtectionRating,
} from '@/types/construction/supportArmorEdit';
import { IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  addGeneratedMountedEquipment,
  clearMountedEquipment,
  linkMountedAmmo,
  removeMountedEquipment,
  updateMountedEquipment,
} from '@/unit-editor/equipmentStoreActions';
import {
  pickPersistedVehicleState,
  withUnitLibraryReceipt,
} from '@/unit-editor/unitDraftPersistence';
import {
  createUnitIdentityActions,
  modificationPatch,
} from '@/unit-editor/unitStoreIdentityActions';
import {
  VehicleState,
  VehicleStore,
  CreateVehicleOptions,
  createDefaultVehicleState,
  createVehicleMountedEquipment,
} from '@/unit-editor/vehicleState';
import { getSupportArmorBarRating } from '@/utils/construction/vehicle/armor';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import { maxExtraCrewSeats } from '@/utils/construction/vehicle/crew';
import { computeFlankMP } from '@/utils/construction/vehicle/engine';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';

// Re-export types for convenience
export type { VehicleStore } from '@/unit-editor/vehicleState';

import {
  autoAllocateArmorLogic,
  clearAllArmorLogic,
  derivePowerAmpWeightLogic,
  setBaseChassisFireConWeightLogic,
  setCruiseMPLogic,
  setEngineRatingLogic,
  setHasSecondaryTurretLogic,
  setIsOmniLogic,
  setLocationArmorLogic,
  setMotionTypeLogic,
  setSecondaryTurretTypeLogic,
  setTonnageLogic,
  setTurretTypeLogic,
  updateEquipmentLocationLogic,
} from '@/unit-editor/vehicleActions';
import {
  withCrewDerivedOnSet,
  withDerivedVehicleCrew,
} from '@/unit-editor/vehicleCrewDerivation';
import {
  attachWeaponQuirks,
  createCarriedQuirkActions,
  mergeCarriedDraft,
} from '@/utils/serialization/carriedWeaponQuirks';

// =============================================================================
// Store Factory
// =============================================================================

/**
 * Create an isolated Zustand store for a single vehicle
 */
export function createVehicleStore(
  initialState: VehicleState,
): StoreApi<VehicleStore> {
  return create<VehicleStore>()(
    persist(
      // Crew is derived (STEP-4-ACCEPTANCE A): every update re-derives it from
      // the one owner, and a crew-only change is never itself an edit.
      withCrewDerivedOnSet((set, _get) => ({
        // Spread initial state, with its crew derived from the same owner
        ...withDerivedVehicleCrew(initialState),
        ...attachWeaponQuirks(initialState),
        // Older drafts can carry stale results after a tonnage or motion edit.
        isSuperheavy: getVehicleArmorProfile(initialState).isSuperheavy,
        flankMP: computeFlankMP(initialState.cruiseMP),

        // =================================================================
        // Identity Actions
        // =================================================================

        ...createUnitIdentityActions<VehicleStore>(set),
        ...createCarriedQuirkActions<VehicleStore>(set),

        // =================================================================
        // Chassis Actions
        // =================================================================

        setTonnage: (tonnage) =>
          set((state) => setTonnageLogic(state, tonnage)),

        setMotionType: (motionType) =>
          set((state) => setMotionTypeLogic(state, motionType)),

        setHasNoControlSystems: (hasNoControlSystems) =>
          set({ hasNoControlSystems, ...modificationPatch() }),
        setIsOmni: (isOmni) => set((state) => setIsOmniLogic(state, isOmni)),

        setBaseChassisFireConWeight: (weight) =>
          set((state) => setBaseChassisFireConWeightLogic(state, weight)),

        // =================================================================
        // Engine & Movement Actions
        // =================================================================

        setEngineType: (type) =>
          set({
            engineType: type,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setEngineRating: (rating) =>
          set((state) => setEngineRatingLogic(state, rating)),

        setCruiseMP: (cruiseMP) =>
          set((state) => setCruiseMPLogic(state, cruiseMP)),

        // =================================================================
        // Turret Actions
        // =================================================================

        setTurretType: (type) =>
          set((state) => setTurretTypeLogic(state, type)),

        setHasSecondaryTurret: (enabled) =>
          set((state) => setHasSecondaryTurretLogic(state, enabled)),

        setSecondaryTurretType: (type) =>
          set((state) => setSecondaryTurretTypeLogic(state, type)),

        // =================================================================
        // Armor Actions
        // =================================================================

        setArmorType: (type) =>
          set((state) => {
            const patch = editSupportArmorType(
              {
                isSupport: state.unitType === UnitType.SUPPORT_VEHICLE,
                armorType: state.armorType,
                usesBarArmor: state.usesBarArmor,
                barRating: state.barRating,
                barMaterialRating: state.barMaterialRating,
              },
              type,
              getSupportArmorBarRating,
            );
            return patch ? { ...patch, ...modificationPatch() } : state;
          }),

        setArmorTonnage: (tonnage) =>
          set({
            armorTonnage: Math.max(0, tonnage),
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setLocationArmor: (location, points) =>
          set((state) => setLocationArmorLogic(state, location, points)),

        autoAllocateArmor: () => set((state) => autoAllocateArmorLogic(state)),

        clearAllArmor: () => set((state) => clearAllArmorLogic(state)),

        // =================================================================
        // Construction Field Actions
        // =================================================================

        setStructureType: (structureType: VehicleStructureType) =>
          set({
            structureType,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setPassengerSlots: (passengerSlots: number) =>
          set({
            passengerSlots: Math.max(0, passengerSlots),
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setExtraCrewSeats: (seats: number) =>
          set((state) => ({
            extraCrewSeats: Math.min(
              maxExtraCrewSeats(state),
              Math.max(0, Math.trunc(seats) || 0),
            ),
            isModified: true,
            lastModifiedAt: Date.now(),
          })),

        setTransporters: (transporters) =>
          set({
            transporters:
              transporters === undefined ? undefined : [...transporters],
            ...modificationPatch(),
          }),

        setFuelTonnage: (fuelTonnage) =>
          set({
            fuelTonnage,
            ...modificationPatch(),
          }),

        setBarRating: (barRating: number | null) =>
          set((state) => {
            const patch = editSupportProtectionRating(
              {
                isSupport: state.unitType === UnitType.SUPPORT_VEHICLE,
                armorType: state.armorType,
                usesBarArmor: state.usesBarArmor === true,
                barRating: state.barRating,
                barMaterialRating: state.barMaterialRating,
              },
              barRating,
            );
            return patch ? { ...patch, ...modificationPatch() } : state;
          }),

        setBarMaterialRating: (barMaterialRating: number | undefined) =>
          set((state) => {
            const patch = editSupportBarMaterialRating(
              {
                isSupport: state.unitType === UnitType.SUPPORT_VEHICLE,
                armorType: state.armorType,
                usesBarArmor: state.usesBarArmor === true,
                barRating: state.barRating,
                barMaterialRating: state.barMaterialRating,
              },
              barMaterialRating,
            );
            return patch ? { ...patch, ...modificationPatch() } : state;
          }),

        derivePowerAmpWeight: (resolvedItems?: IEquipmentItem[]) =>
          set((state) => derivePowerAmpWeightLogic(state, resolvedItems)),

        // =================================================================
        // Special Features Actions
        // =================================================================

        setEnvironmentalSealing: (value) =>
          set({
            hasEnvironmentalSealing: value,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setFlotationHull: (value) =>
          set({
            hasFlotationHull: value,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setAmphibious: (value) =>
          set({
            isAmphibious: value,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setTrailerHitch: (value) =>
          set({
            hasTrailerHitch: value,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        setIsTrailer: (value) =>
          set({
            isTrailer: value,
            isModified: true,
            lastModifiedAt: Date.now(),
          }),

        // =================================================================
        // Equipment Actions
        // =================================================================

        addEquipment: (item: IEquipmentItem, location?, isTurretMounted?) =>
          addGeneratedMountedEquipment(set, (instanceId) =>
            createVehicleMountedEquipment(
              item,
              instanceId,
              location,
              isTurretMounted ?? false,
            ),
          ),

        removeEquipment: (instanceId: string) =>
          set((state) =>
            removeMountedEquipment(state, instanceId, (e) => e.id),
          ),

        updateEquipmentLocation: (instanceId, location, isTurretMounted?) =>
          set((state) =>
            updateEquipmentLocationLogic(
              state,
              instanceId,
              location,
              isTurretMounted,
            ),
          ),

        setEquipmentRearMounted: (instanceId: string, isRearMounted: boolean) =>
          set((state) =>
            updateMountedEquipment(
              state,
              instanceId,
              (e) => e.id,
              (e) => ({
                ...e,
                isRearMounted,
              }),
            ),
          ),

        linkAmmo: (
          weaponInstanceId: string,
          ammoInstanceId: string | undefined,
        ) =>
          set((state) =>
            linkMountedAmmo(
              state,
              weaponInstanceId,
              ammoInstanceId,
              (e) => e.id,
            ),
          ),

        clearAllEquipment: () => set(clearMountedEquipment()),

        // =================================================================
        // Metadata Actions
        // =================================================================

        markModified: (modified = true) => set(modificationPatch(modified)),
      })),
      {
        ...createUnitStorePersistOptions(
          `${DRAFT_PREFIX.vehicle}-${initialState.id}`,
          withUnitLibraryReceipt((state: VehicleStore) =>
            pickPersistedVehicleState(state),
          ),
        ),
        merge: mergeCarriedDraft<VehicleStore>,
      },
    ),
  );
}

/**
 * Create a new vehicle store from options
 */
export function createNewVehicleStore(
  options: CreateVehicleOptions,
): StoreApi<VehicleStore> {
  const initialState = createDefaultVehicleState(options);
  return createVehicleStore(initialState);
}

// =============================================================================
// React Context
// =============================================================================

/**
 * Context for providing the active vehicle's store
 */
export const VehicleStoreContext = createContext<StoreApi<VehicleStore> | null>(
  null,
);

/**
 * Hook to access the vehicle store from context
 *
 * @example
 * const motionType = useVehicleStore((s) => s.motionType);
 * const setMotionType = useVehicleStore((s) => s.setMotionType);
 */
export function useVehicleStore<T>(selector: (state: VehicleStore) => T): T {
  const store = useContext(VehicleStoreContext);

  if (!store) {
    throw new Error(
      'useVehicleStore must be used within a VehicleStoreProvider. ' +
        'Wrap your component tree with <VehicleStoreProvider>.',
    );
  }

  return useStore(store, selector);
}

/**
 * Hook to get the entire vehicle store API
 */
export function useVehicleStoreApi(): StoreApi<VehicleStore> {
  const store = useContext(VehicleStoreContext);

  if (!store) {
    throw new Error(
      'useVehicleStoreApi must be used within a VehicleStoreProvider.',
    );
  }

  return store;
}
