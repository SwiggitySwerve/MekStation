import type {
  IHexGrid,
  IUnitGameState,
  ITerrainFeature,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';

import type { IPhysicalAttackTerrainContext } from './types';

import { coordToKey } from '../hexMath';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { calculateTargetTerrainModifierFromHex } from '../toHit/environmentModifiers';
import { waterDepthAtPosition } from '../waterDepth';

function buildingFeatureForUnit(
  unit: IUnitGameState,
  grid: IHexGrid,
): ITerrainFeature | undefined {
  const hex = grid.hexes.get(coordToKey(unit.position));
  return terrainFeaturesFromString(hex?.terrain ?? '').find(
    (feature) => feature.type === TerrainType.Building && feature.level > 0,
  );
}

/** Two units in one building; hexes without a building id count as one. */
function shareBuilding(
  attacker: ITerrainFeature | undefined,
  target: ITerrainFeature | undefined,
): boolean {
  if (!attacker || !target) return false;
  return (
    attacker.buildingId === undefined ||
    target.buildingId === undefined ||
    attacker.buildingId === target.buildingId
  );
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
    attackerWaterDepth: waterDepthAtPosition(grid, attacker.position),
    targetWaterDepth: waterDepthAtPosition(grid, target.position),
    attackerTerrainFeatures: terrainFeaturesFromString(
      grid.hexes.get(coordToKey(attacker.position))?.terrain ?? '',
    ),
    targetTerrainFeatures: terrainFeaturesFromString(targetHex?.terrain ?? ''),
    attackerHexElevation:
      grid.hexes.get(coordToKey(attacker.position))?.elevation ?? 0,
    targetHexElevation: targetHex?.elevation ?? 0,
    attackerInBuilding: attackerBuilding !== undefined,
    targetInBuilding: targetBuilding !== undefined,
    attackerBuildingId: attackerBuilding?.buildingId,
    targetBuildingId: targetBuilding?.buildingId,
    targetTerrainModifier:
      (calculateTargetTerrainModifierFromHex(targetHex, target)?.value ?? 0) +
      (shareBuilding(attackerBuilding, targetBuilding) ? 1 : 0),
    targetStuck: target.isStuck === true,
  };
}
