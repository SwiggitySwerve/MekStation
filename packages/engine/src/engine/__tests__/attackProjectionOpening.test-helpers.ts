/** @spec openspec/specs/game-session-management/spec.md */
import type {
  IGameConfig,
  IGameSession,
  IGameUnit,
  IHexGrid,
} from '@/types/gameplay';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';

/** CombatVehicle is a stored spelling from before the current unit schema. */
export const LEGACY_VEHICLE = 'CombatVehicle' as UnitType;

export function openAttackProjectionSession(
  config: IGameConfig,
  units: readonly IGameUnit[],
  grid?: IHexGrid,
): IGameSession {
  const hexTerrain = grid ? seedHexTerrainFromGrid(grid) : undefined;
  if (units.some((unit) => unit.unitType === LEGACY_VEHICLE)) {
    const id = 'legacy-vehicle';
    const opening = historicalBattleOpening(id, config, units);
    return hydrateGameSessionFromEvents(id, [
      hexTerrain
        ? { ...opening, payload: { ...opening.payload, hexTerrain } }
        : opening,
    ]);
  }
  return createGameSession(config, units, { hexTerrain });
}

export function makeVehicleInit(): NonNullable<IGameUnit['vehicleInit']> {
  const armor: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 20,
  };
  const structure: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 10,
  };
  return {
    motionType: GroundMotionType.TRACKED,
    originalCruiseMP: 4,
    armor,
    structure,
  };
}
