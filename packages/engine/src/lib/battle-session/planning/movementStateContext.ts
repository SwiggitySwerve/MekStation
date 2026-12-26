/**
 * What the orders that change a unit's mode or altitude read about it. The
 * screen builds it for the unit it shows, the engine for the unit it is asked
 * to change, so both judge an order by the same facts.
 */
import type {
  IHex,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';

import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { lostLocations } from '@/utils/gameplay/legDamage';

type MovementStateFacts = Pick<
  ITacticalCommandContext,
  | 'activeUnitProne'
  | 'activeUnitLockState'
  | 'activeUnitConversionMode'
  | 'activeUnitVehicleMotionType'
  | 'activeUnitVehicleAltitude'
  | 'activeUnitProtoGlider'
  | 'activeUnitProtoAltitude'
  | 'activeUnitLamAirMekAltitude'
  | 'activeUnitAltitudeMpSpent'
  | 'activeUnitTerrain'
  | 'activeUnitElevation'
  | 'activeUnitComponentDamage'
  | 'activeUnitCriticalSlots'
  | 'activeUnitGyroType'
  | 'activeUnitDestroyedLocations'
>;

export type MovementStateContext = MovementStateFacts &
  Pick<
    ITacticalCommandContext,
    | 'activeUnitId'
    | 'canAct'
    | 'activeUnitHasPlannedMovement'
    | 'optionalRules'
    | 'movementCapability'
  >;

/** The facts of `unit`, standing in `hex`. */
export function movementStateFacts(
  unit: IUnitGameState | null | undefined,
  hex: Pick<IHex, 'terrain' | 'elevation'> | null | undefined,
): MovementStateFacts {
  const vehicle =
    unit?.combatState?.kind === 'vehicle' ? unit.combatState.state : undefined;
  const proto =
    unit?.combatState?.kind === 'proto' ? unit.combatState.state : undefined;
  return {
    activeUnitProne: unit?.prone ?? false,
    activeUnitLockState: unit?.lockState,
    activeUnitConversionMode: unit?.conversionMode,
    activeUnitVehicleMotionType: vehicle?.motionType,
    activeUnitVehicleAltitude: vehicle && (vehicle.altitude ?? 0),
    activeUnitProtoGlider: proto && proto.chassisType === ProtoChassis.GLIDER,
    activeUnitProtoAltitude: proto && (proto.altitude ?? 0),
    activeUnitLamAirMekAltitude: unit?.lamAirMekAltitude,
    activeUnitAltitudeMpSpent:
      (unit?.pendingAltitudeControlMpCost ?? 0) +
      (unit?.pendingConversionMpCost ?? 0),
    activeUnitTerrain: hex?.terrain,
    activeUnitElevation: hex?.elevation,
    activeUnitComponentDamage: unit?.componentDamage,
    activeUnitCriticalSlots: unit?.criticalSlotManifest,
    activeUnitGyroType: unit?.gyroType,
    activeUnitDestroyedLocations: unit ? lostLocations(unit) : undefined,
  };
}
