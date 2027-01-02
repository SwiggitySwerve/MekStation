/**
 * Shared simulation setup for generated scenarios and autonomous runs.
 */
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { Facing, GameSide, type IGameUnit } from '@/types/gameplay';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { startRowOf } from '@/utils/gameplay/deployRows';
import {
  deriveObjectivePlacementConfig,
  placeObjectives,
} from '@/utils/gameplay/objectives';
import { wheeledGround } from '@/utils/gameplay/startHexes';
import { itemAt } from '@/utils/indexed';

import type { ISimulationConfig } from './core/types';

import { createGridFromMapPreset } from './presetTerrain';

/** Default for low-level constructors supplied a position without a facing. */
export function facingForPositionedUnit(side: GameSide): Facing {
  return side === GameSide.Player ? Facing.South : Facing.North;
}

/** Place exactly the roster recorded in GameCreated, in its recorded order. */
export function simulationDeployment(
  config: ISimulationConfig,
  roster: readonly IGameUnit[],
): {
  placements: ReturnType<typeof deployPlacementsFor>;
  objectives: ReturnType<typeof simulationObjectives>;
} {
  // A simulation names a radius only, so its board is a hexagon.
  const size = hexagonOf(config.mapRadius);
  const placements = deployPlacementsFor(roster, size);
  const rows = placements.map((p) => p.position.r);
  const playerRows = rows.filter(
    (_, i) => itemAt(roster, i).side === GameSide.Player,
  );
  const opponentRows = rows.filter(
    (_, i) => itemAt(roster, i).side === GameSide.Opponent,
  );
  // A fitted force may span several rows. Keep every occupied row clear
  // of capture objectives, and put defenders on their back row.
  const zone = {
    radius: size.radius,
    playerRow: playerRows.length
      ? Math.max(...playerRows)
      : startRowOf('player', size),
    opponentRow: opponentRows.length
      ? Math.min(...opponentRows)
      : startRowOf('opponent', size),
    deploymentRows: new Set(rows),
  };
  return { placements, objectives: simulationObjectives(config, zone) };
}

function simulationObjectives(
  config: ISimulationConfig,
  zone: Omit<Parameters<typeof placeObjectives>[1], 'reachable'>,
): Record<string, IObjectiveMarker> {
  const objectiveType = config.objectiveType;
  if (
    objectiveType === undefined ||
    objectiveType === ScenarioObjectiveType.Destroy
  ) {
    return {};
  }

  const placementConfig = deriveObjectivePlacementConfig(
    objectiveType,
    config.victoryConditions ?? [],
  );
  if (placementConfig === null) return {};

  const { mapPreset, mapRadius, seed } = config;
  const reachable =
    mapPreset &&
    wheeledGround(createGridFromMapPreset(mapRadius, mapPreset, seed));
  return placeObjectives(placementConfig, { ...zone, reachable }, seed);
}
