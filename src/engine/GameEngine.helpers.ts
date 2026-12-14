import type { IWeapon, IAIUnitState } from '@/simulation/ai/types';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';

import { projectAIUnit } from '@/simulation/ai/AIUnitProjection';
import { TerrainPreset } from '@/types/encounter';
import {
  TerrainType as GameplayTerrainType,
  type IGeneratedMap,
} from '@/types/gameplay/TerrainTypes';
import { centeredScenarioTiles } from '@/utils/gameplay/scenarioTerrain';
import {
  createGridFromHexTerrain,
  createMinimalGrid,
} from '@/utils/gameplay/sessionTerrain';

import type { IAdaptedUnit } from './types';

export { createGridFromHexTerrain, createMinimalGrid };
export {
  hexTerrainFromGrid,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

export function createGridFromGeneratedMap(
  radius: number,
  generatedMap: IGeneratedMap,
): IHexGrid {
  return createGridFromHexTerrain(
    radius,
    centeredScenarioTiles(radius, generatedMap),
  );
}

export function createGridFromTerrainPreset(
  radius: number,
  preset: string | TerrainPreset | undefined,
): IHexGrid {
  const grid = createMinimalGrid(radius);
  const hexes = new Map(grid.hexes);

  for (const [key, hex] of Array.from(hexes.entries())) {
    const { q, r } = hex.coord;
    const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    const stripe = Math.abs(q - r);
    let terrain = GameplayTerrainType.Clear;
    let elevation = 0;

    switch (preset) {
      case TerrainPreset.LightWoods:
        terrain =
          (q * 17 + r * 31 + radius) % 5 === 0
            ? GameplayTerrainType.LightWoods
            : GameplayTerrainType.Clear;
        elevation = ring % 4 === 0 ? 1 : 0;
        break;
      case TerrainPreset.HeavyWoods:
        terrain =
          (q * 13 + r * 19 + radius) % 3 === 0
            ? GameplayTerrainType.HeavyWoods
            : (q + r) % 4 === 0
              ? GameplayTerrainType.LightWoods
              : GameplayTerrainType.Clear;
        elevation = ring % 3 === 0 ? 1 : 0;
        break;
      case TerrainPreset.Urban:
        terrain =
          q === 0 || r === 0 || q + r === 0
            ? GameplayTerrainType.Road
            : stripe % 4 === 0
              ? GameplayTerrainType.Building
              : GameplayTerrainType.Pavement;
        elevation = terrain === GameplayTerrainType.Building ? 1 : 0;
        break;
      case TerrainPreset.Rough:
        terrain =
          ring % 2 === 0 || stripe % 5 === 0
            ? GameplayTerrainType.Rough
            : GameplayTerrainType.Clear;
        elevation = Math.min(3, Math.floor(ring / 3));
        break;
      case TerrainPreset.Clear:
      default:
        terrain = GameplayTerrainType.Clear;
        elevation = 0;
    }

    hexes.set(key, { ...hex, terrain, elevation });
  }

  return { config: { radius }, hexes };
}

export interface IToAIUnitStateOptions {
  /**
   * True when the unit stood up (`UnitStood`) earlier in the current turn's
   * Movement phase without yet declaring movement (`hasJustStood`, MegaMek
   * `48fcb2f64` `GetUpStep.java:63`, `CarefulStandStep.java:67`,
   * `TurnStep.java:78`, `MoveStep.java:575`).
   */
  readonly hasJustStood?: boolean;
}

export function toAIUnitState(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
  gunnery: number,
  options?: IToAIUnitStateOptions,
): IAIUnitState {
  return {
    ...projectAIUnit(unit, weapons, gunnery, unit.ammo),
    ...(options?.hasJustStood === true && unit.prone !== true
      ? { hasJustStood: true }
      : {}),
    // Both voluntary retreat and forced withdrawal use edge-directed movement.
    isRetreating: unit.isRetreating || unit.isWithdrawing,
    retreatTargetEdge: unit.retreatTargetEdge,
  };
}

export function toMovementCapability(
  adapted: IAdaptedUnit,
): IMovementCapability {
  const capability: IMovementCapability = {
    walkMP: adapted.walkMP,
    runMP: adapted.runMP,
    jumpMP: adapted.jumpMP,
  };
  return {
    ...capability,
    ...(adapted.movementMode ? { movementMode: adapted.movementMode } : {}),
    ...(adapted.movementHeatProfile
      ? { movementHeatProfile: adapted.movementHeatProfile }
      : {}),
    ...(adapted.movementTerrainProfile
      ? { movementTerrainProfile: adapted.movementTerrainProfile }
      : {}),
    ...(adapted.turnsAreFree ? { turnsAreFree: true } : {}),
    ...(adapted.pavementRoadBonusProfile
      ? { pavementRoadBonusProfile: adapted.pavementRoadBonusProfile }
      : {}),
    ...(adapted.unitHeight !== undefined
      ? { unitHeight: adapted.unitHeight }
      : {}),
    ...(adapted.unitHeightProfile
      ? { unitHeightProfile: adapted.unitHeightProfile }
      : {}),
    ...(adapted.waterCapability
      ? { waterCapability: adapted.waterCapability }
      : {}),
    ...(adapted.standUpCapability
      ? { standUpCapability: adapted.standUpCapability }
      : {}),
  };
}
