import type {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import type { IAttackerState, IGameState } from '@/types/gameplay';

export type VehicleWeaponToHitContext = {
  readonly vehicleMountLocation?: VehicleLocation | VTOLLocation;
  readonly vehicleIsTurretMounted?: boolean;
};

type VehicleToHitFields = Pick<
  IAttackerState,
  | 'vehicleTurretType'
  | 'vehicleTurretPivotedThisTurn'
  | 'vehicleWeaponMountLocation'
  | 'vehicleWeaponIsTurretMounted'
>;

/** A volley summary may only describe facts common to all selected mounts. */
function hasMixedVehicleMountContexts(
  weapons: readonly VehicleWeaponToHitContext[],
): boolean {
  const [first] = weapons;
  if (!first) return false;
  return weapons.some(
    (candidate) =>
      candidate.vehicleMountLocation !== first.vehicleMountLocation ||
      candidate.vehicleIsTurretMounted !== first.vehicleIsTurretMounted,
  );
}

export function deriveVehicleToHitContext(
  attackerUnit: Pick<IGameState['units'][string], 'combatState'>,
  weapons: readonly VehicleWeaponToHitContext[],
  recordedPivot = false,
): VehicleToHitFields {
  if (attackerUnit.combatState?.kind !== 'vehicle') return {};
  const weapon = weapons[0];
  if (
    weapon?.vehicleMountLocation === undefined ||
    weapon.vehicleIsTurretMounted === undefined ||
    hasMixedVehicleMountContexts(weapons)
  )
    return {};

  return {
    vehicleTurretType: attackerUnit.combatState.state.turretType,
    vehicleTurretPivotedThisTurn:
      recordedPivot ||
      attackerUnit.combatState.state.turretPivotedThisTurn === true,
    vehicleWeaponMountLocation: weapon.vehicleMountLocation,
    vehicleWeaponIsTurretMounted: weapon.vehicleIsTurretMounted ?? false,
  };
}
