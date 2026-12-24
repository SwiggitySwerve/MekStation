import type { IUnitGameState, MovementConversionMode } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { isOnOrInStructure } from '../combatAirborne';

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

/** Above the hex surface and not landed on a roof or bridge of the hex. */
export function isAirborneVTOLOrWiGEForPhysicalAttack(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
  movementMode: string | undefined,
  terrainFeatures: readonly ITerrainFeature[] = [],
): boolean {
  if (movementMode !== 'vtol' && movementMode !== 'wige') return false;

  switch (unit?.combatState?.kind) {
    case 'aero':
    case 'proto':
    case 'vehicle': {
      const altitude = unit.combatState.state.altitude ?? 0;
      return altitude > 0 && !isOnOrInStructure(terrainFeatures, altitude);
    }
    default:
      return false;
  }
}
