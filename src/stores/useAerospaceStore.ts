import { createContext, useContext } from 'react';
/**
 * Aerospace Store Factory
 *
 * Creates isolated Zustand stores for individual aerospace fighters.
 * Each aerospace has its own store instance with independent persistence.
 * Parallels useVehicleStore.ts but for aerospace units.
 */
import { create, StoreApi, useStore } from 'zustand';
import { persist } from 'zustand/middleware';

import { aerospaceStructuralIntegrity } from '@/services/conversion/BlkParserService.helpers';
import { DRAFT_PREFIX } from '@/services/persistence/customizerDraftKeys';
import { createUnitStorePersistOptions } from '@/stores/unitStorePersistOptions';
import { IEquipmentItem } from '@/types/equipment';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import {
  AerospaceState,
  AerospaceActions,
  AerospaceStore,
  type AerospaceStoreSet,
  CreateAerospaceOptions,
  aerospaceHeatSinkPool,
  createDefaultAerospaceState,
  createAerospaceMountedEquipment,
  unitTypeForAerospaceSubType,
} from '@/unit-editor/aerospaceState';
import {
  addGeneratedMountedEquipment,
  clearMountedEquipment,
  linkMountedAmmo,
  removeMountedEquipment,
  updateMountedEquipment,
} from '@/unit-editor/equipmentStoreActions';
import {
  pickPersistedAerospaceState,
  withUnitLibraryReceipt,
} from '@/unit-editor/unitDraftPersistence';
import {
  createUnitIdentityActions,
  modificationPatch,
  modifiedPatch,
} from '@/unit-editor/unitStoreIdentityActions';
import {
  aerospaceEngineRatingForDesign,
  aerospaceEngineTypeForEngine,
  aerospaceSafeThrustForRating,
  engineTypeForAerospaceEngine,
  normalizeAerospaceEngineRating,
  resolveAerospaceEngineRatingFamily,
} from '@/utils/construction/aerospace/engineRating';
import {
  fwsFuelPointsForMassEdit,
  reconcileFwsEditorFuel,
} from '@/utils/construction/aerospace/fixedWingSupportEditorFuel';
import { isFwsFuelPointCount } from '@/utils/construction/aerospace/fixedWingSupportInputs';
import { calculateFuelPoints } from '@/utils/construction/aerospace/fuelCalculations';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import { createAerospaceArmorActions } from './aerospaceArmorActions';

// Re-export types for convenience
export type { AerospaceStore } from '@/unit-editor/aerospaceState';
import {
  attachWeaponQuirks,
  createCarriedQuirkActions,
  mergeCarriedDraft,
} from '@/utils/serialization/carriedWeaponQuirks';

// =============================================================================
// Helper Functions
// =============================================================================

const CLEARED_CONVENTIONAL_FIELDS = {
  usesBarArmor: undefined,
  barRating: undefined,
  barMaterialRating: undefined,
  structuralTechRating: undefined,
  engineTechRating: undefined,
  armorTechRating: undefined,
  baseChassisFireConWeight: undefined,
  vstol: undefined,
} as const;

const CLEARED_SMALL_CRAFT_FIELDS = {
  smallCraftArmorType: undefined,
  smallCraftArmorTechBase: undefined,
  lifeBoats: undefined,
  escapePods: undefined,
  designType: undefined,
  originalBuildYear: undefined,
} as const;

function stripQuartersTransporters(
  transporters: readonly string[] | undefined,
): readonly string[] | undefined {
  if (transporters === undefined) return undefined;
  const remaining = transporters.filter(
    (line) => !line.split(':')[0].toLowerCase().includes('quarters'),
  );
  return remaining.length > 0 ? remaining : undefined;
}

type AerospaceStoreGet = () => AerospaceStore;

function createAerospaceDomainActions(
  set: AerospaceStoreSet,
  get: AerospaceStoreGet,
): Omit<
  AerospaceActions,
  | keyof ReturnType<typeof createUnitIdentityActions<AerospaceStore>>
  | 'addQuirk'
  | 'removeQuirk'
  | 'addWeaponQuirk'
  | 'removeWeaponQuirk'
  | 'addEquipment'
  | 'removeEquipment'
  | 'updateEquipmentArc'
  | 'linkAmmo'
  | 'clearAllEquipment'
  | 'markModified'
> {
  return {
    setTonnage: (tonnage) =>
      set((state) => {
        const next = { ...state, tonnage };
        return modifiedPatch({
          tonnage,
          weightClass: getAerospaceWeightClass(tonnage, {
            unitType: state.unitType,
            subType: state.aerospaceSubType,
            isFixedWingSupport: state.isFixedWingSupport,
          }),
          engineRating: aerospaceEngineRatingForDesign(next),
          structuralIntegrity: aerospaceStructuralIntegrity(next),
        });
      }),
    ...createAerospaceArmorActions(set),
    setBaseChassisFireConWeight: (weight) =>
      set(
        modifiedPatch({
          baseChassisFireConWeight:
            weight === undefined ? undefined : Math.max(0, weight),
        }),
      ),
    setIsOmni: (isOmni) =>
      set(
        modifiedPatch({
          isOmni,
          ...(!isOmni
            ? {
                baseChassisFireConWeight: undefined,
                omniPodHeatSinks: undefined,
              }
            : {}),
        }),
      ),
    // MegaMekLab rebuilds the entity when the fighter type changes
    // (ASStructureTab.fighterTypeChanged), so the unit type follows the Sub-Type.
    setAerospaceSubType: (aerospaceSubType) =>
      set((state) => {
        const unitType = unitTypeForAerospaceSubType(aerospaceSubType);
        const keepConventional =
          aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER;
        const keepSmallCraft =
          aerospaceSubType === AerospaceSubType.SMALL_CRAFT;
        const isFixedWingSupport = keepConventional
          ? state.isFixedWingSupport
          : undefined;
        const next = {
          ...state,
          aerospaceSubType,
          unitType,
          isFixedWingSupport,
        };
        return modifiedPatch({
          aerospaceSubType,
          unitType,
          isFixedWingSupport,
          weightClass: getAerospaceWeightClass(state.tonnage, {
            unitType,
            subType: aerospaceSubType,
            isFixedWingSupport,
          }),
          engineRating: aerospaceEngineRatingForDesign(next),
          structuralIntegrity: aerospaceStructuralIntegrity(next),
          ...(keepConventional ? {} : CLEARED_CONVENTIONAL_FIELDS),
          ...(keepSmallCraft ? {} : CLEARED_SMALL_CRAFT_FIELDS),
        });
      }),

    setEngineType: (engineType) =>
      set(() => {
        const aerospaceEngineType = aerospaceEngineTypeForEngine(engineType);
        return modifiedPatch({
          engineType,
          aerospaceEngineType,
        });
      }),
    setAerospaceEngineType: (aerospaceEngineType) =>
      set((state) =>
        modifiedPatch({
          aerospaceEngineType,
          engineType: engineTypeForAerospaceEngine(aerospaceEngineType, state),
        }),
      ),
    setEngineRating: (engineRating) =>
      set((state) => {
        const family = resolveAerospaceEngineRatingFamily(state);
        if (family === 'smallCraft') {
          return modifiedPatch({ engineRating: 0 });
        }
        const normalizedRating = normalizeAerospaceEngineRating(
          family,
          engineRating,
        );
        const safeThrust = aerospaceSafeThrustForRating({
          ...state,
          engineRating: normalizedRating,
        });
        return modifiedPatch({
          engineRating: normalizedRating,
          safeThrust,
          maxThrust: calculateMaxThrust(safeThrust),
          structuralIntegrity: aerospaceStructuralIntegrity({
            ...state,
            safeThrust,
          }),
        });
      }),
    setSafeThrust: (safeThrust) =>
      set((state) => {
        const next = { ...state, safeThrust };
        return modifiedPatch({
          safeThrust,
          maxThrust: calculateMaxThrust(safeThrust),
          engineRating: aerospaceEngineRatingForDesign(next),
          structuralIntegrity: aerospaceStructuralIntegrity(next),
        });
      }),
    setFuelTons: (tons) =>
      set((state) => {
        if (!state.isFixedWingSupport)
          return modifiedPatch({ fuelTons: Math.max(0, tons) });
        const fuelPoints = fwsFuelPointsForMassEdit(state, tons);
        return fuelPoints === undefined ? state : modifiedPatch({ fuelPoints });
      }),
    setFuelPoints: (fuelPoints) =>
      set((state) =>
        state.isFixedWingSupport && isFwsFuelPointCount(fuelPoints)
          ? modifiedPatch({ fuelPoints })
          : state,
      ),

    setStructuralIntegrity: (si) =>
      set(modifiedPatch({ structuralIntegrity: Math.max(1, si) })),
    setCockpitType: (cockpitType) =>
      set((state) =>
        modifiedPatch({
          cockpitType,
          engineRating: aerospaceEngineRatingForDesign({
            ...state,
            cockpitType,
          }),
        }),
      ),
    setHeatSinks: (count) =>
      set((state) => {
        const heatSinks = Math.max(0, count);
        return modifiedPatch({
          heatSinks,
          heatSinkPool: aerospaceHeatSinkPool(heatSinks, state.doubleHeatSinks),
        });
      }),
    setDoubleHeatSinks: (doubleHeatSinks) =>
      set((state) =>
        modifiedPatch({
          doubleHeatSinks,
          heatSinkPool: aerospaceHeatSinkPool(state.heatSinks, doubleHeatSinks),
        }),
      ),
    setCrew: (crew) =>
      set((state) =>
        modifiedPatch({
          crew,
          // Editing crew invalidates source-only quarters lines while preserving bay transporters.
          ...(state.transporters !== undefined
            ? { transporters: stripQuartersTransporters(state.transporters) }
            : {}),
        }),
      ),

    setHasBombBay: (hasBombBay) =>
      set(
        modifiedPatch({
          hasBombBay,
          bombCapacity: hasBombBay ? get().bombCapacity : 0,
        }),
      ),
    setBombCapacity: (capacity) =>
      set(modifiedPatch({ bombCapacity: Math.max(0, capacity) })),
    setReinforcedCockpit: (hasReinforcedCockpit) =>
      set(modifiedPatch({ hasReinforcedCockpit })),
    setEjectionSeat: (hasEjectionSeat) =>
      set(modifiedPatch({ hasEjectionSeat })),
  };
}

function aerospacePersistOptions(initialState: AerospaceState) {
  return {
    ...createUnitStorePersistOptions(
      `${DRAFT_PREFIX.aerospace}-${initialState.id}`,
      withUnitLibraryReceipt((state: AerospaceStore) =>
        pickPersistedAerospaceState(state),
      ),
    ),
    merge: mergeCarriedDraft<AerospaceStore>,
  };
}

/** All pricing edits, including mounting or removing a propeller, use the same
 * reconciliation as draft hydration and duplication. */
function deriveAerospaceFuel(state: AerospaceState) {
  if (state.isFixedWingSupport) return reconcileFwsEditorFuel(state);
  const fuelTons = state.fuelTons ?? 0;
  return {
    fuelTons,
    fuelPoints: calculateFuelPoints(fuelTons, state.aerospaceEngineType),
  };
}

function createAerospaceStoreState(
  initialState: AerospaceState,
  update: AerospaceStoreSet,
  get: AerospaceStoreGet,
): AerospaceStore {
  const set: AerospaceStoreSet = (partial) =>
    update((state) => {
      const patch = typeof partial === 'function' ? partial(state) : partial;
      if (patch === state) return state;
      const repricesFuel =
        'fuelTons' in patch ||
        'fuelPoints' in patch ||
        'aerospaceEngineType' in patch ||
        'engineType' in patch ||
        'isFixedWingSupport' in patch ||
        (state.isFixedWingSupport &&
          ('engineTechRating' in patch ||
            'tonnage' in patch ||
            'motionType' in patch ||
            'equipment' in patch));
      return repricesFuel
        ? { ...patch, ...deriveAerospaceFuel({ ...state, ...patch }) }
        : patch;
    });
  return {
    ...initialState,
    ...attachWeaponQuirks(initialState),
    // Registry duplication and reopened drafts supply safe thrust/tonnage; maxThrust and weightClass are derived.
    maxThrust: calculateMaxThrust(initialState.safeThrust),
    weightClass: getAerospaceWeightClass(initialState.tonnage, {
      unitType: initialState.unitType,
      subType: initialState.aerospaceSubType,
      isFixedWingSupport: initialState.isFixedWingSupport,
    }),
    // Rebuild computed fields from the authored draft values.
    heatSinkPool: aerospaceHeatSinkPool(
      initialState.heatSinks,
      initialState.doubleHeatSinks,
    ),
    ...deriveAerospaceFuel(initialState),
    ...createUnitIdentityActions<AerospaceStore>(set),
    ...createCarriedQuirkActions<AerospaceStore>(set),
    ...createAerospaceDomainActions(set, get),

    addEquipment: (item: IEquipmentItem, arc?) =>
      addGeneratedMountedEquipment(set, (instanceId) =>
        createAerospaceMountedEquipment(item, instanceId, arc),
      ),

    removeEquipment: (instanceId: string) =>
      set((state) => removeMountedEquipment(state, instanceId, (e) => e.id)),

    updateEquipmentArc: (instanceId: string, arc) =>
      set((state) =>
        updateMountedEquipment(
          state,
          instanceId,
          (e) => e.id,
          (e) => ({ ...e, location: arc }),
        ),
      ),

    linkAmmo: (weaponInstanceId: string, ammoInstanceId: string | undefined) =>
      set((state) =>
        linkMountedAmmo(state, weaponInstanceId, ammoInstanceId, (e) => e.id),
      ),

    clearAllEquipment: () => set(clearMountedEquipment()),
    markModified: (modified = true) => set(modificationPatch(modified)),
  };
}

export function createAerospaceStore(
  initialState: AerospaceState,
): StoreApi<AerospaceStore> {
  return create<AerospaceStore>()(
    persist(
      (set, get) => createAerospaceStoreState(initialState, set, get),
      aerospacePersistOptions(initialState),
    ),
  );
}

/** Create a new aerospace store from options */
export function createNewAerospaceStore(
  options: CreateAerospaceOptions,
): StoreApi<AerospaceStore> {
  return createAerospaceStore(createDefaultAerospaceState(options));
}

// =============================================================================
// React Context
// =============================================================================

/**
 * Context for providing the active aerospace's store
 */
export const AerospaceStoreContext =
  createContext<StoreApi<AerospaceStore> | null>(null);

/**
 * Hook to access the aerospace store from context
 *
 * @example
 * const safeThrust = useAerospaceStore((s) => s.safeThrust);
 * const setSafeThrust = useAerospaceStore((s) => s.setSafeThrust);
 */
function useRequiredAerospaceStore(hookName: string): StoreApi<AerospaceStore> {
  const store = useContext(AerospaceStoreContext);
  if (!store) {
    throw new Error(
      `${hookName} must be used within an AerospaceStoreProvider.`,
    );
  }
  return store;
}

export const useAerospaceStore = <T>(
  selector: (state: AerospaceStore) => T,
): T => useStore(useRequiredAerospaceStore('useAerospaceStore'), selector);

export const useAerospaceStoreApi = (): StoreApi<AerospaceStore> =>
  useRequiredAerospaceStore('useAerospaceStoreApi');
