/**
 * Battle Armor Store Actions
 *
 * Pure action-group builders for `useBattleArmorStore.ts`, delegating domain
 * synchronization to the single Battle Armor owners in
 * `packages/engine/src/utils/construction/battlearmor/`.
 */

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { IEquipmentItem } from '@/types/equipment';
import {
  BattleArmorStore,
  createBattleArmorMountedEquipment,
} from '@/unit-editor/battleArmorState';
import {
  addMountedEquipment,
  clearMountedEquipment,
  removeMountedEquipment,
  updateMountedEquipment,
} from '@/unit-editor/equipmentStoreActions';
import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';
import {
  battleArmorBinShots,
  withBattleArmorBinShots,
} from '@/utils/construction/battlearmor/binShots';
import {
  stripBattleArmorMountQualifiers,
  syncBattleArmorChassisType,
  syncBattleArmorFireResistantToggle,
  syncBattleArmorFromArmorCode,
  syncBattleArmorFromTypedArmor,
  syncBattleArmorManipulatorEquipment,
  syncBattleArmorMimeticToggle,
  syncBattleArmorStealthToggle,
  syncBattleArmorTechBase,
  syncBattleArmorTurretMount,
  syncBattleArmorTurretSize,
} from '@/utils/construction/battlearmor/libraryMapping';
import {
  isMechanicalJumpBoosterMount,
  syncBattleArmorJumpMP,
  syncBattleArmorMechanicalJumpBoosters,
  syncBattleArmorMotionType,
  syncBattleArmorUmuMP,
} from '@/utils/construction/battlearmor/propulsionSync';
import { toPersonnelBattleArmorWeightClass } from '@/utils/construction/battlearmor/weightClass';
import { generateUUID } from '@/utils/uuid';

export type BattleArmorStoreSet = (
  partial:
    | Partial<BattleArmorStore>
    | ((state: BattleArmorStore) => Partial<BattleArmorStore>),
) => void;

const setFinite = (
  set: BattleArmorStoreSet,
  value: number,
  patch: (n: number) => Partial<BattleArmorStore>,
) => {
  if (Number.isFinite(value)) set(modifiedPatch(patch(value)));
};

function createBattleArmorProtectionActions(set: BattleArmorStoreSet) {
  return {
    setArmorType: (armorType: BattleArmorStore['armorType']) =>
      set((state) =>
        modifiedPatch(syncBattleArmorFromArmorCode(armorType, state.armorType)),
      ),
    setBaArmorType: (baArmorType: BattleArmorStore['baArmorType']) =>
      set((state) =>
        modifiedPatch(
          syncBattleArmorFromTypedArmor(baArmorType, state.armorType),
        ),
      ),
    setArmorPerTrooper: (armorPerTrooper: number) =>
      setFinite(set, armorPerTrooper, (n) => ({
        armorPerTrooper: Math.max(0, n),
      })),
  };
}

function createBattleArmorMountAndSpecialActions(set: BattleArmorStoreSet) {
  return {
    setAPMount: (hasAPMount: boolean) => set(modifiedPatch({ hasAPMount })),
    setModularMount: (hasModularMount: boolean) =>
      set(modifiedPatch({ hasModularMount })),
    setTurretMount: (hasTurretMount: boolean) =>
      set(modifiedPatch(syncBattleArmorTurretMount(hasTurretMount))),
    setTurretSize: (size: number) => {
      if (Number.isFinite(size))
        set((state) =>
          modifiedPatch(
            syncBattleArmorTurretSize(size, state.hasModularTurret),
          ),
        );
    },
    setModularTurret: (hasModularTurret: boolean) =>
      set(modifiedPatch({ hasModularTurret })),
    setStealthSystem: (hasStealthSystem: boolean, stealthType?: string) =>
      set((state) =>
        modifiedPatch(
          syncBattleArmorStealthToggle(state, hasStealthSystem, stealthType),
        ),
      ),
    setMimeticArmor: (hasMimeticArmor: boolean) =>
      set((state) =>
        modifiedPatch(syncBattleArmorMimeticToggle(state, hasMimeticArmor)),
      ),
    setFireResistantArmor: (hasFireResistantArmor: boolean) =>
      set((state) =>
        modifiedPatch(
          syncBattleArmorFireResistantToggle(state, hasFireResistantArmor),
        ),
      ),
  };
}

function createBattleArmorMovementActions(set: BattleArmorStoreSet) {
  return {
    setSquadSize: (squadSize: number) =>
      setFinite(set, squadSize, (n) => ({
        squadSize: Math.max(1, Math.min(6, n)),
      })),
    setMotionType: (motionType: BattleArmorStore['motionType']) =>
      set((state) =>
        modifiedPatch(
          syncBattleArmorMotionType(motionType, state, generateUUID),
        ),
      ),
    setGroundMP: (groundMP: number) =>
      setFinite(set, groundMP, (n) => ({ groundMP: Math.max(0, n) })),
    setJumpMP: (jumpMP: number) => {
      if (Number.isFinite(jumpMP))
        set((state) =>
          modifiedPatch(syncBattleArmorJumpMP(jumpMP, state, generateUUID)),
        );
    },
    setMechanicalJumpBoosters: (hasMechanicalJumpBoosters: boolean) =>
      set((state) =>
        modifiedPatch(
          syncBattleArmorMechanicalJumpBoosters(
            hasMechanicalJumpBoosters,
            state,
            generateUUID,
          ),
        ),
      ),
    setUmuMP: (umuMP: number) => {
      if (Number.isFinite(umuMP))
        set((state) =>
          modifiedPatch(syncBattleArmorUmuMP(umuMP, state, generateUUID)),
        );
    },
  };
}

function createBattleArmorClassificationActions(set: BattleArmorStoreSet) {
  return {
    setTechBase: (techBase: BattleArmorStore['techBase']) =>
      set((state) => modifiedPatch(syncBattleArmorTechBase(techBase, state))),
    setChassisType: (chassisType: BattleArmorStore['chassisType']) =>
      set((state) =>
        modifiedPatch(syncBattleArmorChassisType(chassisType, state)),
      ),
    setWeightClass: (weightClass: BattleArmorStore['weightClass']) => {
      const normalized = toPersonnelBattleArmorWeightClass(weightClass);
      if (normalized !== undefined)
        set(modifiedPatch({ weightClass: normalized }));
    },
    setWeightPerTrooper: (weightPerTrooper: number) => {
      if (
        Number.isFinite(weightPerTrooper) &&
        weightPerTrooper > 0 &&
        Number.isSafeInteger(Math.round(weightPerTrooper))
      )
        set(modifiedPatch({ weightPerTrooper }));
    },
  };
}

function createBattleArmorManipulatorActions(
  set: BattleArmorStoreSet,
): Pick<BattleArmorStore, 'setLeftManipulator' | 'setRightManipulator'> {
  return {
    setLeftManipulator: (leftManipulator) =>
      set((state) =>
        modifiedPatch({
          leftManipulator,
          equipment: syncBattleArmorManipulatorEquipment(
            state.equipment,
            BattleArmorLocation.LEFT_ARM,
            leftManipulator,
          ),
        }),
      ),
    setRightManipulator: (rightManipulator) =>
      set((state) =>
        modifiedPatch({
          rightManipulator,
          equipment: syncBattleArmorManipulatorEquipment(
            state.equipment,
            BattleArmorLocation.RIGHT_ARM,
            rightManipulator,
          ),
        }),
      ),
  };
}

export function createBattleArmorCoreActions(
  set: BattleArmorStoreSet,
): Pick<
  BattleArmorStore,
  | 'setTechBase'
  | 'setChassisType'
  | 'setWeightClass'
  | 'setWeightPerTrooper'
  | 'setSquadSize'
  | 'setMotionType'
  | 'setGroundMP'
  | 'setJumpMP'
  | 'setMechanicalJumpBoosters'
  | 'setUmuMP'
  | 'setLeftManipulator'
  | 'setRightManipulator'
  | 'setArmorType'
  | 'setBaArmorType'
  | 'setArmorPerTrooper'
  | 'setAPMount'
  | 'setModularMount'
  | 'setTurretMount'
  | 'setTurretSize'
  | 'setModularTurret'
  | 'setStealthSystem'
  | 'setMimeticArmor'
  | 'setFireResistantArmor'
> {
  return {
    ...createBattleArmorClassificationActions(set),
    ...createBattleArmorMovementActions(set),
    ...createBattleArmorManipulatorActions(set),
    ...createBattleArmorProtectionActions(set),
    ...createBattleArmorMountAndSpecialActions(set),
  };
}

export function createBattleArmorEquipmentActions(
  set: BattleArmorStoreSet,
): Pick<
  BattleArmorStore,
  | 'addEquipment'
  | 'removeEquipment'
  | 'updateEquipmentLocation'
  | 'setEquipmentAPMount'
  | 'setEquipmentTurretMount'
  | 'setEquipmentModular'
  | 'setEquipmentShots'
  | 'clearAllEquipment'
> {
  return {
    addEquipment: (item: IEquipmentItem, location?) => {
      const instanceId = generateUUID();
      const mounted = createBattleArmorMountedEquipment(
        item,
        instanceId,
        location,
      );
      set((state) => ({
        ...addMountedEquipment(state, mounted),
        ...(mounted.isTurretMounted ? { hasTurretMount: true } : {}),
        ...(isMechanicalJumpBoosterMount(mounted)
          ? { hasMechanicalJumpBoosters: true }
          : {}),
      }));
      return instanceId;
    },
    removeEquipment: (instanceId: string) =>
      set((state) => {
        const removed = state.equipment.find((e) => e.id === instanceId);
        const patch = removeMountedEquipment(state, instanceId, (e) => e.id);
        return {
          ...patch,
          ...(removed && isMechanicalJumpBoosterMount(removed)
            ? {
                hasMechanicalJumpBoosters: patch.equipment.some(
                  isMechanicalJumpBoosterMount,
                ),
              }
            : {}),
        };
      }),
    updateEquipmentLocation: (instanceId: string, location) =>
      set((state) => ({
        ...updateMountedEquipment(
          state,
          instanceId,
          (e) => e.id,
          (e) => ({
            ...e,
            equipmentId: stripBattleArmorMountQualifiers(e.equipmentId, {
              location: true,
            }),
            location,
            isTurretMounted: location === BattleArmorLocation.TURRET,
          }),
        ),
        ...(location === BattleArmorLocation.TURRET
          ? { hasTurretMount: true }
          : {}),
      })),
    setEquipmentAPMount: (instanceId: string, isAPMount) =>
      set((state) => ({
        ...updateMountedEquipment(
          state,
          instanceId,
          (e) => e.id,
          (e) => ({
            ...e,
            equipmentId: isAPMount
              ? e.equipmentId
              : stripBattleArmorMountQualifiers(e.equipmentId, { apm: true }),
            isAPMount,
          }),
        ),
        ...(isAPMount ? { hasAPMount: true } : {}),
      })),
    setEquipmentTurretMount: (instanceId: string, isTurretMounted) =>
      set((state) => ({
        ...updateMountedEquipment(
          state,
          instanceId,
          (e) => e.id,
          (e) => ({
            ...e,
            equipmentId: stripBattleArmorMountQualifiers(e.equipmentId, {
              location: true,
            }),
            location: isTurretMounted
              ? BattleArmorLocation.TURRET
              : e.location === BattleArmorLocation.TURRET
                ? BattleArmorLocation.SQUAD
                : e.location,
            isTurretMounted,
          }),
        ),
        ...(isTurretMounted ? { hasTurretMount: true } : {}),
      })),
    setEquipmentModular: (instanceId: string, isModular) =>
      set((state) => ({
        ...updateMountedEquipment(
          state,
          instanceId,
          (e) => e.id,
          (e) => ({
            ...e,
            isModular,
          }),
        ),
        ...(isModular ? { hasModularMount: true } : {}),
      })),
    setEquipmentShots: (instanceId: string, shots) =>
      set((state) =>
        updateMountedEquipment(
          state,
          instanceId,
          (e) => e.id,
          (e) =>
            battleArmorBinShots(e)?.choices.includes(shots)
              ? withBattleArmorBinShots(e, shots)
              : e,
        ),
      ),
    clearAllEquipment: () =>
      set((state) => ({
        ...clearMountedEquipment(),
        ...(state.equipment.some(isMechanicalJumpBoosterMount)
          ? { hasMechanicalJumpBoosters: false }
          : {}),
      })),
  };
}
