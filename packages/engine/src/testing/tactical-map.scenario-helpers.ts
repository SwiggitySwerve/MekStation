import type { IHexTerrain, IMovementCapability } from '@/types/gameplay';
import type { MapMovementPointLegendState } from '@/types/gameplay/MapMovementLegend';

import { TerrainType } from '@/types/gameplay';

import { tacticalMapHexTerrain } from './tactical-map.fixtures';

/** The default terrain with two clear cells: `origin` at 0, `climb` at 2. */
export function tacticalMapClearClimbTerrain(
  origin: IHexTerrain['coordinate'],
  climb: IHexTerrain['coordinate'],
): readonly IHexTerrain[] {
  return [
    ...tacticalMapHexTerrain.filter(({ coordinate: { q, r } }) =>
      [origin, climb].every((cell) => cell.q !== q || cell.r !== r),
    ),
    {
      coordinate: origin,
      elevation: 0,
      features: [{ type: TerrainType.Clear, level: 0 }],
    },
    {
      coordinate: climb,
      elevation: 2,
      features: [{ type: TerrainType.Clear, level: 0 }],
    },
  ];
}

/** The walk-selected MP legend of a resolved capability. */
export function tacticalMapWalkLegend(
  capability: IMovementCapability,
): MapMovementPointLegendState {
  return {
    active: 'walk',
    movementMode: capability.movementMode,
    walkMP: capability.walkMP,
    runMP: capability.runMP,
    jumpMP: capability.jumpMP,
    jumpAvailable: capability.jumpMP > 0,
  };
}
