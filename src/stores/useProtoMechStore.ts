import { createContext, useContext } from 'react';
import { create, StoreApi, useStore } from 'zustand';
import { persist } from 'zustand/middleware';

import { createUnitStorePersistOptions } from '@/stores/unitStorePersistOptions';
import { IEquipmentItem } from '@/types/equipment';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  addGeneratedMountedEquipment,
  clearMountedEquipment,
  linkMountedAmmo,
  removeMountedEquipment,
  updateMountedEquipment,
} from '@/unit-editor/equipmentStoreActions';
import { BV_AFFECTING_KEYS } from '@/unit-editor/protoMechBvKeys';
import { withMainGunLabel } from '@/unit-editor/protoMechMainGunLabel';
import {
  ProtoMechState,
  ProtoMechStore,
  CreateProtoMechOptions,
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
  createProtoMechMountedEquipment,
  createEmptyProtoMechArmorAllocation,
} from '@/unit-editor/protoMechState';
import {
  pickPersistedProtoMechState,
  withUnitLibraryReceipt,
} from '@/unit-editor/unitDraftPersistence';
import {
  createUnitIdentityActions,
  modificationPatch,
} from '@/unit-editor/unitStoreIdentityActions';
import {
  allocateProtoArmor,
  setProtoArmorEquipment,
  setProtoJumpJetEquipment,
  setProtoMagneticClampEquipment,
  setProtoMyomerBoosterEquipment,
  computeProtoEngineRating,
  computeRunMP,
  computeProtoStructure,
  computeProtoWalkMPForRating,
  clampProtoMovement,
  getProtoWeightClass,
  PROTO_MAX_TONNAGE,
  PROTO_MIN_TONNAGE,
  protoJumpLimit,
  protoTonnageChangeError,
} from '@/utils/construction/protomech';
import { createSmallUnitQuirkActions } from '@/utils/serialization/smallUnitQuirks';

export type { ProtoMechStore } from '@/unit-editor/protoMechState';

/**
 * Create an isolated Zustand store for a single ProtoMech unit.
 *
 * This factory installs a BV-aware `set` wrapper that refreshes
 * `state.bvBreakdown` whenever a BV-affecting field changes. The recompute
 * is intentionally synchronous so the breakdown is always consistent with
 * the latest state — force-level tools and the parity harness depend on it.
 */
/**
 * One tonnage range, 2–15 t, for every motive: MegaMekLab's spinner is
 * `SpinnerNumberModel(2, 2, 15, 1)` (PMChassisView.java:79). Ultraheavy is a mass above
 * TestProtoMek.MAX_STD_TONNAGE (9), not a chassis (PMChassisView.java:205-207), so the
 * range does not depend on the motive.
 */
function clampProtoTonnage(tonnage: number): number {
  return Math.max(PROTO_MIN_TONNAGE, Math.min(PROTO_MAX_TONNAGE, tonnage));
}

export function createProtoMechStore(
  initialState: ProtoMechState,
): StoreApi<ProtoMechStore> {
  // Seed the breakdown from the initial state so the store ships a valid BV
  // from construction time — consumers never see an `undefined` breakdown
  // during the first render.
  const seededInitialState: ProtoMechState = {
    ...initialState,
    bvBreakdown:
      initialState.bvBreakdown ?? computeProtoMechBVFromState(initialState),
  };

  return create<ProtoMechStore>()(
    persist(
      (baseSet, _get) => {
        /**
         * BV-aware set: after delegating to zustand's `baseSet`, if the post-
         * update state differs on any BV-affecting field, recompute and store
         * a fresh breakdown in the SAME tick. This keeps `bvBreakdown` as a
         * derived-but-persisted field: callers can either read it directly
         * from state or selector-subscribe to it and it stays in sync.
         */
        const set: typeof baseSet = ((partial, replace) => {
          // Snapshot the relevant fields before the update.
          const before = _get();
          // Delegate to the real zustand setter first.
          (baseSet as (p: unknown, r?: boolean) => void)(partial, replace);
          const after = _get();

          let bvDirty = false;
          for (const key of BV_AFFECTING_KEYS) {
            if (before[key] !== after[key]) {
              bvDirty = true;
              break;
            }
          }

          if (bvDirty) {
            const nextBreakdown = computeProtoMechBVFromState(after);
            (baseSet as (p: Partial<ProtoMechState>) => void)({
              bvBreakdown: nextBreakdown,
            });
          }
        }) as typeof baseSet;

        return {
          // Spread seeded initial state (includes a computed bvBreakdown)
          ...seededInitialState,

          // =================================================================
          // Identity Actions
          // =================================================================

          ...createUnitIdentityActions<ProtoMechStore>(set),
          ...createSmallUnitQuirkActions<ProtoMechStore>(set),

          // =================================================================
          // Classification Actions
          // =================================================================

          // MML keeps the walk on a tonnage edit and refuses the edit when the engine
          // rating would be invalid (PMStructureTab.java:446-456); like setEngineRating,
          // a refusal throws with the reason and leaves the store untouched.
          setTonnage: (tonnage) =>
            set((state) => {
              const clampedTonnage = clampProtoTonnage(tonnage);
              const refusal = protoTonnageChangeError(
                clampedTonnage,
                state.walkMP,
                state.chassisType,
              );
              if (refusal !== undefined) throw new RangeError(refusal);
              return {
                tonnage: clampedTonnage,
                // The stored class is persisted and written into the saved record.
                weightClass: getProtoWeightClass(clampedTonnage),
                structureByLocation: computeProtoStructure(
                  clampedTonnage,
                  state.chassisType,
                  state.hasMainGun,
                ),
                engineRating: computeProtoEngineRating(
                  clampedTonnage,
                  state.walkMP,
                  state.chassisType,
                ),
                ...modificationPatch(),
              };
            }),

          setPointSize: (pointSize) =>
            set({
              pointSize: Math.max(1, Math.min(5, pointSize)),
              ...modificationPatch(),
            }),

          setChassisType: (chassisType) =>
            set((state) => {
              // The tonnage range is the same for every motive, so it is kept.
              const tonnage = state.tonnage;
              // MML refreshes the movement spinners on a motive change: walk to the
              // motive's minimum, jump to its limit (a glider's is 0).
              const { walk: walkMP, jump } = clampProtoMovement({
                walk: state.walkMP,
                jump: state.jumpMP,
                tonnage,
                chassis: chassisType,
                equipment: state.equipment,
              });
              const glidingWings =
                chassisType === ProtoChassis.GLIDER
                  ? state.glidingWings
                  : false;
              const equipment =
                jump !== state.jumpMP
                  ? setProtoJumpJetEquipment(jump, state.equipment, state.id)
                  : state.equipment;
              return {
                chassisType,
                tonnage,
                structureByLocation: computeProtoStructure(
                  tonnage,
                  chassisType,
                  state.hasMainGun,
                ),
                walkMP,
                cruiseMP: walkMP,
                flankMP: computeRunMP(walkMP, state.hasMyomerBooster),
                engineRating: computeProtoEngineRating(
                  tonnage,
                  walkMP,
                  chassisType,
                ),
                jumpMP: jump,
                glidingWings,
                equipment,
                ...modificationPatch(),
              };
            }),

          // =================================================================
          // Movement Actions
          // =================================================================

          setEngineRating: (engineRating) =>
            set((state) => {
              const walkMP = computeProtoWalkMPForRating(
                state.tonnage,
                engineRating,
                state.chassisType,
                state.walkMP,
              );
              return {
                engineRating,
                walkMP,
                cruiseMP: walkMP,
                flankMP: computeRunMP(walkMP, state.hasMyomerBooster),
                ...modificationPatch(),
              };
            }),

          setCruiseMP: (cruiseMP) =>
            set((state) => {
              const walkMP = Math.max(1, cruiseMP);
              return {
                walkMP,
                cruiseMP: walkMP,
                flankMP: computeRunMP(walkMP, state.hasMyomerBooster),
                engineRating: computeProtoEngineRating(
                  state.tonnage,
                  walkMP,
                  state.chassisType,
                ),
                ...modificationPatch(),
              };
            }),

          setWalkMP: (mp) =>
            set((state) => {
              // MML limits walk to the motive minimum and the engine, and snaps jump
              // down when walk drops below it (MovementView.java:370-371).
              const { walk: walkMP, jump: jumpMP } = clampProtoMovement({
                walk: mp,
                jump: state.jumpMP,
                tonnage: state.tonnage,
                chassis: state.chassisType,
                equipment: state.equipment,
              });
              const equipment =
                jumpMP !== state.jumpMP
                  ? setProtoJumpJetEquipment(jumpMP, state.equipment, state.id)
                  : state.equipment;
              return {
                walkMP,
                jumpMP,
                cruiseMP: walkMP,
                flankMP: computeRunMP(walkMP, state.hasMyomerBooster),
                engineRating: computeProtoEngineRating(
                  state.tonnage,
                  walkMP,
                  state.chassisType,
                ),
                equipment,
                ...modificationPatch(),
              };
            }),

          setJumpMP: (jumpMP) =>
            set((state) => {
              const limit = protoJumpLimit(
                state.walkMP,
                state.chassisType,
                state.equipment,
              );
              const nextJumpMP = Number.isFinite(jumpMP)
                ? Math.max(0, Math.min(Math.trunc(jumpMP), limit))
                : state.jumpMP;
              return {
                jumpMP: nextJumpMP,
                equipment: setProtoJumpJetEquipment(
                  nextJumpMP,
                  state.equipment,
                  state.id,
                ),
                ...modificationPatch(),
              };
            }),

          // =================================================================
          // Structure & Armor Actions
          // =================================================================

          setArmorType: (armorType) =>
            set((state) => ({
              armorType,
              equipment: setProtoArmorEquipment(
                armorType,
                state.equipment,
                `${state.id}-edp-armor`,
              ),
              ...modificationPatch(),
            })),

          setLocationArmor: (location, points) =>
            set((state) => ({
              armorByLocation: {
                ...state.armorByLocation,
                [location]: Math.max(0, points),
              },
              ...modificationPatch(),
            })),

          setLocationStructure: (location, points) =>
            set((state) => ({
              structureByLocation: {
                ...state.structureByLocation,
                [location]: Math.max(0, points),
              },
              ...modificationPatch(),
            })),

          autoAllocateArmor: () =>
            set((state) => ({
              armorByLocation: allocateProtoArmor(
                state.tonnage,
                state.hasMainGun,
                state.chassisType,
                state.structureByLocation,
              ),
              ...modificationPatch(),
            })),

          clearAllArmor: () =>
            set({
              armorByLocation: createEmptyProtoMechArmorAllocation(),
              ...modificationPatch(),
            }),

          // =================================================================
          // Main Gun Actions
          // =================================================================

          setMainGun: (hasMainGun) =>
            set((state) => ({
              hasMainGun,
              structureByLocation: computeProtoStructure(
                state.tonnage,
                state.chassisType,
                hasMainGun,
              ),
              // Clear the weapon ID when disabling the main gun mount
              mainGunWeaponId: hasMainGun ? undefined : undefined,
              ...modificationPatch(),
            })),

          setMainGunWeaponId: (weaponId) =>
            set({
              // null means "clear"; store as undefined for JSON cleanliness
              mainGunWeaponId: weaponId ?? undefined,
              ...modificationPatch(),
            }),

          // =================================================================
          // Special System Actions
          // =================================================================

          setMyomerBooster: (hasMyomerBooster) =>
            set((state) => ({
              hasMyomerBooster,
              flankMP: computeRunMP(state.walkMP, hasMyomerBooster),
              equipment: setProtoMyomerBoosterEquipment(
                hasMyomerBooster,
                state.equipment,
                `${state.id}-myomer-booster`,
              ),
              ...modificationPatch(),
            })),

          setMagneticClamps: (hasMagneticClamps) =>
            set((state) => ({
              hasMagneticClamps,
              equipment: setProtoMagneticClampEquipment(
                hasMagneticClamps,
                state.equipment,
                `${state.id}-magnetic-clamp`,
              ),
              ...modificationPatch(),
            })),

          setExtendedTorsoTwist: (hasExtendedTorsoTwist) =>
            set({ hasExtendedTorsoTwist, ...modificationPatch() }),

          setGlidingWings: (glidingWings) =>
            set({ glidingWings, ...modificationPatch() }),

          // =================================================================
          // Equipment Actions
          // =================================================================

          addEquipment: (item: IEquipmentItem, location?) =>
            addGeneratedMountedEquipment(set, (instanceId) =>
              createProtoMechMountedEquipment(item, instanceId, location),
            ),

          removeEquipment: (instanceId: string) =>
            set((state) =>
              withMainGunLabel(
                removeMountedEquipment(state, instanceId, (e) => e.id),
              ),
            ),

          updateEquipmentLocation: (instanceId: string, location) =>
            set((state) =>
              withMainGunLabel(
                updateMountedEquipment(
                  state,
                  instanceId,
                  (e) => e.id,
                  (e) => ({
                    ...e,
                    location,
                  }),
                ),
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

          clearAllEquipment: () =>
            set(withMainGunLabel(clearMountedEquipment())),

          // =================================================================
          // Metadata Actions
          // =================================================================

          markModified: (modified = true) => set(modificationPatch(modified)),

          // =================================================================
          // BV Actions
          // =================================================================

          // Force a BV recompute from the current state. Useful after bulk
          // updates (e.g. imports) or when a consumer needs a fresh breakdown
          // outside the normal setter flow. Writes through `baseSet` directly
          // to bypass the dirtiness check — the caller is explicitly asking.
          recomputeBV: () => {
            const next = computeProtoMechBVFromState(_get());
            (baseSet as (p: Partial<ProtoMechState>) => void)({
              bvBreakdown: next,
            });
          },
        };
      },
      createUnitStorePersistOptions(
        `megamek-protomech-${initialState.id}`,
        withUnitLibraryReceipt((state: ProtoMechStore) =>
          pickPersistedProtoMechState(state),
        ),
      ),
    ),
  );
}

/**
 * Create a new ProtoMech store from options
 */
export function createNewProtoMechStore(
  options: CreateProtoMechOptions,
): StoreApi<ProtoMechStore> {
  const initialState = createDefaultProtoMechState(options);
  return createProtoMechStore(initialState);
}

// =============================================================================
// React Context
// =============================================================================

/**
 * Context for providing the active ProtoMech's store
 */
export const ProtoMechStoreContext =
  createContext<StoreApi<ProtoMechStore> | null>(null);

/**
 * Hook to access the ProtoMech store from context
 */
export function useProtoMechStore<T>(
  selector: (state: ProtoMechStore) => T,
): T {
  const store = useContext(ProtoMechStoreContext);

  if (!store) {
    throw new Error('Missing ProtoMechStoreContext provider.');
  }

  return useStore(store, selector);
}

/**
 * Hook to get the entire ProtoMech store API
 */
export function useProtoMechStoreApi(): StoreApi<ProtoMechStore> {
  const store = useContext(ProtoMechStoreContext);

  if (!store) {
    throw new Error('Missing ProtoMechStoreContext provider.');
  }

  return store;
}
