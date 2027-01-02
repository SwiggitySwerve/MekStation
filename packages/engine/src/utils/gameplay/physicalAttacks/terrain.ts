import type {
  IGameEvent,
  IHexGrid,
  IPhysicalDisplacement,
  IUnitGameState,
  ITerrainFeature,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackTerrainContext,
} from './types';

import { isSameBuilding, shelterFromMelee } from '../buildingShelter';
import { coordToKey } from '../hexMath';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { calculateTargetTerrainModifierFromHex } from '../toHit/environmentModifiers';
import { unitWaterDepth } from '../unitInWater';

function buildingFeatureForUnit(
  unit: IUnitGameState,
  grid: IHexGrid,
): ITerrainFeature | undefined {
  const hex = grid.hexes.get(coordToKey(unit.position));
  return terrainFeaturesFromString(hex?.terrain ?? '').find(
    (feature) => feature.type === TerrainType.Building && feature.level > 0,
  );
}

/** The buildings both units stand in, and whether one keeps melee out. */
function buildingFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
  grid: IHexGrid,
) {
  const attackerBuilding = buildingFeatureForUnit(attacker, grid);
  const targetBuilding = buildingFeatureForUnit(target, grid);
  return {
    attackerInBuilding: attackerBuilding !== undefined,
    targetInBuilding: targetBuilding !== undefined,
    attackerBuildingId: attackerBuilding?.buildingId,
    targetBuildingId: targetBuilding?.buildingId,
    targetShelter: shelterFromMelee(grid, attacker, target),
  };
}

/** The unit in the hex it stood in before any blow logged after `sequence`. */
export function whereItStood(
  events: readonly IGameEvent[],
  sequence: number,
  unit: IUnitGameState,
): IUnitGameState {
  const shove = events
    .filter((event) => event.sequence > sequence)
    .flatMap(
      ({ payload }) =>
        (payload as { displacements?: readonly IPhysicalDisplacement[] })
          .displacements ?? [],
    )
    .find(({ unitId }) => unitId === unit.id);
  return shove ? { ...unit, position: shove.from } : unit;
}

/**
 * The input of a declared blow, asking the buildings where `attacker` and
 * `target` stood when it was declared. MegaMek takes every to-hit before any
 * blow lands (TWGameManager.java:12233-12240), so a unit shoved into a building
 * since is still struck.
 */
export function withBuildingsAsDeclared(
  input: IPhysicalAttackInput,
  grid: IHexGrid | undefined,
  attacker: IUnitGameState,
  target: IUnitGameState,
): IPhysicalAttackInput {
  const { terrainContext } = input;
  if (!grid || !terrainContext) return input;
  return {
    ...input,
    terrainContext: {
      ...terrainContext,
      ...buildingFacts(attacker, target, grid),
    },
  };
}

/**
 * Build the represented terrain context consumed by physical-attack
 * restrictions and to-hit modifiers (Compute.java:3184-3337, MegaMek 48fcb2f64). Legacy/simple terrain tags only expose coarse building
 * occupancy; encoded terrain metadata may also expose a stable building id.
 */
export function buildPhysicalTerrainContext(
  attacker: IUnitGameState,
  target: IUnitGameState,
  grid: IHexGrid,
): IPhysicalAttackTerrainContext {
  const attackerBuilding = buildingFeatureForUnit(attacker, grid);
  const targetBuilding = buildingFeatureForUnit(target, grid);

  const targetHex = grid.hexes.get(coordToKey(target.position));
  return {
    attackerWaterDepth: unitWaterDepth(grid, attacker),
    targetWaterDepth: unitWaterDepth(grid, target),
    attackerTerrainFeatures: terrainFeaturesFromString(
      grid.hexes.get(coordToKey(attacker.position))?.terrain ?? '',
    ),
    targetTerrainFeatures: terrainFeaturesFromString(targetHex?.terrain ?? ''),
    attackerHexElevation:
      grid.hexes.get(coordToKey(attacker.position))?.elevation ?? 0,
    targetHexElevation: targetHex?.elevation ?? 0,
    ...buildingFacts(attacker, target, grid),
    targetTerrainModifier:
      (calculateTargetTerrainModifierFromHex(targetHex, target)?.value ?? 0) +
      (isSameBuilding(attackerBuilding, targetBuilding) ? 1 : 0),
    targetStuck: target.isStuck === true,
  };
}
