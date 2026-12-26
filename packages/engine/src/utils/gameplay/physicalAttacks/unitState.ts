import type { IUnitGameState, MovementConversionMode } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';

import { isOnOrInStructure } from '../combatAirborne';
import { squadAltitude } from '../movement/squadFlight';

const LAM_CONVERSION_MODE_BY_NUMBER = {
  0: 'mek',
  1: 'airmek',
  2: 'fighter',
} as const;

const LAM_CONVERSION_MODE_BY_STRING = {
  mek: 'mek',
  mech: 'mek',
  airmek: 'airmek',
  airmech: 'airmek',
  fighter: 'fighter',
  vehicle: 'vehicle',
  tracked: 'vehicle',
  wheeled: 'vehicle',
} as const;

/** Battle armor whose magnetic claws hold on harder. */
export function hasMagneticClaws(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): boolean {
  return (
    unit?.combatState?.kind === 'squad' &&
    unit.combatState.state.hasMagneticClaws === true
  );
}

export function isVehicleCrewStunned(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): boolean {
  return (
    unit?.combatState?.kind === 'vehicle' &&
    unit.combatState.state.motive.crewStunnedPhases > 0
  );
}

export function normalizedLamConversionMode(
  value: MovementConversionMode | string | number | undefined,
): 'mek' | 'airmek' | 'fighter' | 'vehicle' | undefined {
  if (typeof value === 'number') {
    return LAM_CONVERSION_MODE_BY_NUMBER[
      value as keyof typeof LAM_CONVERSION_MODE_BY_NUMBER
    ];
  }

  return LAM_CONVERSION_MODE_BY_STRING[
    value as keyof typeof LAM_CONVERSION_MODE_BY_STRING
  ];
}

type FlyingUnit = Partial<
  Pick<
    IUnitGameState,
    | 'combatState'
    | 'destroyed'
    | 'isAirborne'
    | 'lamAirMekAltitude'
    | 'motionType'
    | 'unitType'
  >
>;

/** Levels above the hex surface the unit's state records, if it records any. */
export function recordedAltitude(unit: FlyingUnit): number | undefined {
  switch (unit.combatState?.kind) {
    case 'aero':
    case 'proto':
    case 'vehicle':
      return unit.combatState.state.altitude;
    case 'squad':
    case 'platoon':
      return squadAltitude(unit);
    default:
      return unit.lamAirMekAltitude;
  }
}

/** Whether the unit flies as a VTOL or WiGE does, landed or not. */
export function fliesAsVtolOrWige(
  unit: FlyingUnit,
  movementMode?: string,
): boolean {
  // An AirMek off the ground is a WiGE (LandAirMek.java:608), as is a glider.
  if ((unit.lamAirMekAltitude ?? 0) > 0) return true;
  // A squad or platoon with a recorded altitude is a VTOL one.
  if (squadAltitude(unit) !== undefined) return true;
  const combat = unit.combatState;
  if (
    combat?.kind === 'proto' &&
    combat.state.chassisType === ProtoChassis.GLIDER
  )
    return true;
  const mode = (
    movementMode ??
    (combat?.kind === 'vehicle' ? combat.state.motionType : undefined) ??
    unit.motionType ??
    unit.unitType
  )?.toLowerCase();
  return mode === 'vtol' || mode === 'wige';
}

/**
 * A VTOL or WiGE above the hex surface and not landed on a roof or bridge of
 * the hex (Entity.java:14126-14146). A state that records no altitude is
 * airborne when it says so.
 */
export function isAirborneVTOLOrWiGEForPhysicalAttack(
  unit: FlyingUnit | undefined,
  movementMode: string | undefined,
  terrainFeatures: readonly ITerrainFeature[] = [],
): boolean {
  if (!unit || unit.destroyed || !fliesAsVtolOrWige(unit, movementMode))
    return false;
  const altitude = recordedAltitude(unit);
  if (altitude === undefined) return unit.isAirborne === true;
  return altitude > 0 && !isOnOrInStructure(terrainFeatures, altitude);
}
