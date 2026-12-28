/**
 * Which Battle Value list each mount goes into. The vehicle adapter and the
 * look-up units (`../lookUpUnitBV.ts`) share it. Defensive identities take
 * precedence over ammunition, and ammunition over the offensive roles.
 */
import type { IVehicleMountedEquipment } from '@/types/unit/VehicleInterfaces';

import type { VehicleBVInput, VehicleWeaponMount } from './vehicleBVTypes';

import {
  getDefensiveEquipmentKind,
  getOffensiveBVRole,
} from '../battleValueEquipment';
import {
  isAmmunitionEquipmentId as isAmmo,
  isSavedAmmoBin,
} from '../equipmentBV/catalogLoader';

export type VehicleBVMount = Pick<IVehicleMountedEquipment, 'equipmentId'> &
  Partial<
    Pick<
      IVehicleMountedEquipment,
      | 'isAmmo'
      | 'name'
      | 'isRearMounted'
      | 'isTurretMounted'
      | 'isSponsonMounted'
    >
  > & { readonly location: unknown; readonly bvOverride?: number };

/** Shared mount classification for editor-state and domain-unit BV paths. */
function isAmmoMount(item: VehicleBVMount): boolean {
  return item.isAmmo ?? isSavedAmmoBin(item.equipmentId, item.name);
}

/**
 * Heuristic: decide whether an item is a weapon.
 * Anything that is not ammo and not a known "system" item counts as a weapon.
 */
function isLikelyWeapon(equipmentId: string): boolean {
  const n = equipmentId.toLowerCase();
  if (isAmmo(n)) return false;
  if (n.includes('heat-sink') || n.includes('heatsink')) return false;
  if (n.includes('jump-jet')) return false;
  if (n.includes('case')) return false;
  if (n.includes('cargo')) return false;
  if (n.includes('infantry-bay')) return false;
  return true;
}

/** Sort mounts into the lists `VehicleBVInput` names, keeping their order. */
export function partitionVehicleBVMounts(
  mounts: readonly VehicleBVMount[],
): Required<
  Pick<
    VehicleBVInput,
    'weapons' | 'ammo' | 'defensiveEquipment' | 'offensiveEquipment'
  >
> {
  const weapons: VehicleWeaponMount[] = [];
  const ammo: NonNullable<VehicleBVInput['ammo']> = [];
  const defensiveEquipment: NonNullable<VehicleBVInput['defensiveEquipment']> =
    [];
  const offensiveEquipment: NonNullable<VehicleBVInput['offensiveEquipment']> =
    [];
  for (const item of mounts) {
    if (getDefensiveEquipmentKind(item.equipmentId)) {
      defensiveEquipment.push({
        id: item.equipmentId,
        location: String(item.location),
        ...(isAmmoMount(item) ? { isAmmo: true } : {}),
      });
    } else if (isAmmoMount(item)) {
      ammo.push({
        id: item.equipmentId,
        location: String(item.location),
        bvOverride: item.bvOverride,
      });
    } else if (getOffensiveBVRole(item.equipmentId) === 'equipment') {
      offensiveEquipment.push({
        id: item.equipmentId,
        location: String(item.location),
      });
    } else if (isLikelyWeapon(item.equipmentId)) {
      weapons.push({
        id: item.equipmentId,
        location: String(item.location),
        isRearMounted: item.isRearMounted,
        isTurretMounted: item.isTurretMounted,
        isSponsonMounted: item.isSponsonMounted,
      });
    }
  }
  return { weapons, ammo, defensiveEquipment, offensiveEquipment };
}
