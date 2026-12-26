/**
 * What makes a QuadVee differ from another four-legged 'Mech: its other mode,
 * the turret its torso becomes, and the track or wheel in each leg (MegaMek
 * 48fcb2f64 QuadVee.java).
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { isHeavyDutyGyro } from '../gyroRules';
import { isLegLost } from '../legDamage';
import { legLocations } from '../legLocations';
import { withWalkMP } from './movementCapability';
import {
  isExplicitQuadVeeVehicleMode,
  isRuntimeConversionInProgress,
} from './runtimeConversionMode';

const LEGS = legLocations({ isQuad: true });

/** The slot of each leg that holds its track or wheel. */
const DRIVE_SLOT = 5;

type ChassisState = Pick<
  IUnitGameState,
  'isQuad' | 'conversionMode' | 'unitType'
>;
type DriveState = Pick<
  IUnitGameState,
  | 'componentDamage'
  | 'coreBreachedLeg'
  | 'criticalSlotManifest'
  | 'destroyedLocations'
>;

/** Of the four-legged units only a QuadVee has a conversion mode. */
export function isQuadVee(unit: ChassisState): boolean {
  return unit.isQuad === true && unit.conversionMode !== undefined;
}

/** Whether the unit is a QuadVee on its tracks or wheels. */
export function isDrivingQuadVee(unit: ChassisState): boolean {
  return (
    isQuadVee(unit) &&
    isExplicitQuadVeeVehicleMode({
      conversionMode: unit.conversionMode,
      unitType: unit.unitType,
    })
  );
}

function legSlots(unit: Pick<DriveState, 'criticalSlotManifest'>) {
  return LEGS.map((leg) => ({ leg, slots: unit.criticalSlotManifest?.[leg] }));
}

/** Wheels instead of tracks. */
export function hasQuadVeeWheels(
  unit: Pick<DriveState, 'criticalSlotManifest'>,
): boolean {
  return legSlots(unit).some(({ slots }) =>
    slots?.some(({ componentName }) => /wheel/i.test(componentName)),
  );
}

/** Legs lost, or with the track or wheel in them destroyed. */
export function lostQuadVeeDrives(unit: DriveState): number {
  return legSlots(unit).filter(
    ({ leg, slots }) =>
      isLegLost(unit, leg) ||
      slots?.some(
        ({ slotIndex, destroyed }) => slotIndex === DRIVE_SLOT && destroyed,
      ),
  ).length;
}

/**
 * MP to change mode: 2, and 1 for each hit actuator, conversion gear, track or
 * wheel in a leg (QuadVee.java:412-429).
 */
export function quadVeeConversionCost(
  manifest: IUnitGameState['criticalSlotManifest'],
): number {
  return (
    2 +
    LEGS.flatMap((leg) => manifest?.[leg] ?? []).filter(
      ({ slotIndex, destroyed }) => slotIndex <= DRIVE_SLOT && destroyed,
    ).length
  );
}

/**
 * Cruising speed on tracks or wheels: wheels add 1 MP, and each lost leg,
 * track or wheel takes a quarter, all four everything (QuadVee.java:171-195).
 * Actuators and hips do not count. Water does not stop a sealed 'Mech on its
 * tracks (Mek.java:5069-5108). The difference is recorded, so resolving a
 * capability again changes nothing.
 */
export function withQuadVeeDrive(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (capability.legDamageWalkMP !== undefined) return capability;
  const whole = capability.walkMP + (hasQuadVeeWheels(unit) ? 1 : 0);
  const lost = lostQuadVeeDrives(unit);
  const left = lost >= 4 ? 0 : whole - Math.floor((whole * lost) / 4);
  const driven = withWalkMP(capability, left);
  return {
    ...driven,
    // It sprints no further than it runs (QuadVee.java:236-245).
    sprintMP: driven.runMP,
    legDamageWalkMP: capability.walkMP - left,
    ...(isRuntimeConversionInProgress(unit)
      ? {}
      : {
          waterCapability: { ...capability.waterCapability, sealedDrive: true },
        }),
  };
}

/**
 * How many hexsides the torso turns. On tracks or wheels it is a turret that
 * turns all the way round. On its legs it does too, until the gyro is hit: one
 * hit keeps it from facing straight back, two leave one hexside. A heavy-duty
 * gyro ignores one hit (QuadVee.java:458-485).
 */
export function quadVeeTurretRange(
  unit: ChassisState & Pick<IUnitGameState, 'componentDamage' | 'gyroType'>,
): 1 | 2 | 3 {
  if (isDrivingQuadVee(unit)) return 3;
  const hits =
    (unit.componentDamage?.gyroHits ?? 0) -
    (isHeavyDutyGyro(unit.gyroType) ? 1 : 0);
  if (hits <= 0) return 3;
  return hits === 1 ? 2 : 1;
}

/**
 * The unit as its own move sees it. A QuadVee that changes mode is still at it
 * until the move is over (MovePathHandler.java:2567, 1811-1853), but declaring
 * the move has cleared what it paid.
 */
export function duringItsMove(unit: IUnitGameState): IUnitGameState {
  return unit.convertedThisTurn && isQuadVee(unit)
    ? { ...unit, pendingConversionStepCount: 1 }
    : unit;
}

/** Whether it rolls as a vehicle: in the mode it began the turn in. */
export function rollsOnDrives(unit: IUnitGameState): boolean {
  return isQuadVee(unit) && spendsVehicleMP(unit, isDrivingQuadVee(unit));
}

/** A QuadVee keeps the MP of the mode it began the turn in while it converts. */
export function spendsVehicleMP(
  unit: IUnitGameState,
  vehicleMode: boolean,
): boolean {
  return vehicleMode !== isRuntimeConversionInProgress(unit);
}
