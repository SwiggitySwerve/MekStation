import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import {
  getEquipmentPayloadWeight,
  isComponentWeightManagedEquipment,
} from '@/utils/equipment/equipmentWeightAccounting';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type { getEditorMechWeightBreakdown } from './editorMechWeight';

import {
  isNativeMegaMekMiscAmmoId,
  isNativeMegaMekWeaponMount,
} from './catalogWeight';
import { roundStandardConstructionMass } from './roundedMass';

export type MechPayloadEquipmentTerm = 'weapon' | 'ammo' | 'miscEquipment';

/**
 * Classify one BattleMech mounted equipment record into its MegaMek `TestEntity`
 * raw weight term (`getWeightWeapon`, `getWeightAmmo`, or `getWeightMiscEquip`),
 * or `null` when its mass is excluded from payload because it is owned by
 * structural/component calculations (`getWeightHeatSinks`, `getWeightStructure`,
 * `getWeightArmor`, or `jumpJetWeight` -> `getWeightMiscEquip`).
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `TestEntity.java:631-668` (`getWeightMiscEquip` exclusions & sum)
 * - `TestEntity.java:716-725` (`getWeightWeapon`)
 * - `TestEntity.java:753-770` (`getWeightAmmo`)
 */
export function classifyMechMountedEquipmentTerm(
  item: Pick<
    IMountedEquipmentInstance,
    'equipmentId' | 'category' | 'isRemovable'
  >,
): MechPayloadEquipmentTerm | null {
  if (isComponentWeightManagedEquipment(item)) {
    return null;
  }
  const id = item.equipmentId.trim().toLowerCase();
  if (
    item.category === EquipmentCategory.AMMUNITION ||
    isNativeMegaMekMiscAmmoId(id)
  ) {
    return 'ammo';
  }
  if (isNativeMegaMekWeaponMount({ id, category: item.category })) {
    return 'weapon';
  }
  return 'miscEquipment';
}

export interface MechPayloadWeightTerms {
  readonly miscEquipment: number;
  readonly weapon: number;
  readonly ammo: number;
  readonly total: number;
}

/**
 * Partition `getEquipmentPayloadWeight(equipment)` into its three `TestEntity`
 * payload terms without re-pricing any mount. Unallocated mounts (`location ===
 * undefined`, such as `nocrit:SmartRoboticControlSystem:None`) retain their
 * priced weight and Java term.
 */
export function projectMechPayloadWeightTerms(
  equipment: readonly IMountedEquipmentInstance[],
): MechPayloadWeightTerms {
  let miscEquipment = 0;
  let weapon = 0;
  let ammo = 0;
  for (const item of equipment) {
    const term = classifyMechMountedEquipmentTerm(item);
    if (term === 'weapon') weapon += item.weight;
    else if (term === 'ammo') ammo += item.weight;
    else if (term === 'miscEquipment') miscEquipment += item.weight;
  }
  return {
    miscEquipment,
    weapon,
    ammo,
    total: miscEquipment + weapon + ammo,
  };
}

/**
 * BattleMech carrying-space tonnage (`TestEntity.getWeightCarryingSpace`).
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `TestEntity.java:1995-2003` sums `Entity.getTroopCarryingSpace()`
 *   (`Entity.java:12359-12367`, `InfantryCompartment`) plus non-quarters
 *   `Entity.getTransportBays()` (`Entity.java:12316-12325`, `Bay`).
 * - `MtfFile.java:1186` and `Mek.java:553,1153-1188` only construct
 *   `LiftHoist` (`ExternalCargo`), `BattleArmorHandles`, `ClampMountMek`, and
 *   `ProtoMekClampMount` — never `InfantryCompartment` or `Bay`.
 * - BattleMech `Cargo`, `Liquid Storage`, and `Cargo Container` installations
 *   are `MiscType` equipment (`MiscType.java:8603,8675`) priced under
 *   `getWeightMiscEquip`, not carrying space.
 */
export function getMechCarryingSpaceWeight(): number {
  return 0;
}

/**
 * Raw BattleMech equipment weight terms corresponding to the six mounted
 * terms of `TestMek` / `TestEntity.calculateWeightExact` (MegaMek 48fcb2f64a1b).
 */
export interface MechRawEquipmentWeightTerms {
  readonly getWeightMiscEquip: number;
  readonly getWeightWeapon: number;
  readonly getWeightAmmo: number;
  readonly getWeightPowerAmp: number;
  readonly getWeightCarryingSpace: number;
  readonly getArmoredComponentWeight: number;
}

export interface IMechInstalledMass {
  /** All installed mass in tons, including purchased armor. */
  readonly exact: number;
  /** Standard verifier result, separate from the local capacity balance. */
  readonly verifierRounded: number;
  /** Removable and unallocated payload, excluding managed components. */
  readonly payload: number;
  /** Payload plus installed jets and retained systems, counted once. */
  readonly mounted: number;
  readonly terms: MechRawEquipmentWeightTerms;
}

/**
 * Keep the original editor summation order independent of the six categories.
 * MegaMek 48fcb2f64a1b, TestEntity.java:993-1033,2069-2078.
 */
export function measureMechInstalledMass(
  breakdown: ReturnType<typeof getEditorMechWeightBreakdown>,
  equipment: readonly IMountedEquipmentInstance[],
): IMechInstalledMass | undefined {
  const { weights } = breakdown;
  const payload = getEquipmentPayloadWeight(equipment);
  const exact = weights.totalStructuralWeight + payload;
  const verifierRounded = roundStandardConstructionMass(exact);
  const terms = mountedTerms(breakdown, equipment);
  if (
    !isValidWeight(verifierRounded) ||
    !Object.values(weights).every(isValidWeight) ||
    !Object.values(terms).every(isValidWeight) ||
    equipment.some(
      (item) =>
        !isValidWeight(item.weight) && !isComponentWeightManagedEquipment(item),
    )
  ) {
    return undefined;
  }
  return {
    exact,
    verifierRounded,
    payload,
    mounted: weights.jumpJetWeight + weights.retainedEquipmentWeight + payload,
    terms,
  };
}

function mountedTerms(
  { weights, retainedTerms }: ReturnType<typeof getEditorMechWeightBreakdown>,
  equipment: readonly IMountedEquipmentInstance[],
): MechRawEquipmentWeightTerms {
  const payload = projectMechPayloadWeightTerms(equipment);
  return {
    getWeightMiscEquip:
      weights.jumpJetWeight +
      retainedTerms.miscEquipment +
      payload.miscEquipment,
    getWeightWeapon: payload.weapon,
    getWeightAmmo: retainedTerms.ammo + payload.ammo,
    getWeightPowerAmp: retainedTerms.powerAmplifiers,
    getWeightCarryingSpace: getMechCarryingSpaceWeight(),
    getArmoredComponentWeight: retainedTerms.armoredComponents,
  };
}
