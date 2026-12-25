import type { IWeapon, IAIUnitState } from '@/simulation/ai/types';
import type {
  IGameState,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { IGeneratedMap } from '@/types/gameplay/TerrainTypes';

import {
  projectAIUnit,
  type RosterOpening,
} from '@/simulation/ai/AIUnitProjection';
import { withFireModes } from '@/simulation/ai/AIWeaponFireModes';
import { centeredScenarioTiles } from '@/utils/gameplay/scenarioTerrain';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

export { createMinimalGrid } from '@/utils/gameplay/sessionTerrain';

export function createGridFromGeneratedMap(
  radius: number,
  generatedMap: IGeneratedMap,
): IHexGrid {
  return createGridFromHexTerrain(
    radius,
    centeredScenarioTiles(radius, generatedMap),
  );
}

interface IToAIUnitStateOptions {
  /**
   * True when the unit stood up (`UnitStood`) earlier in the current turn's
   * Movement phase without yet declaring movement (`hasJustStood`, MegaMek
   * `48fcb2f64` `GetUpStep.java:63`, `CarefulStandStep.java:67`,
   * `TurnStep.java:78`, `MoveStep.java:575`).
   */
  readonly hasJustStood?: boolean;
  /** Given for a possible target, so the computer sees how hurt it is. */
  readonly opening?: RosterOpening;
  /** Given for a possible target, so the computer knows a convoy's trucks. */
  readonly mission?: IGameState['mission'];
}

export function toAIUnitState(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
  gunnery: number,
  options?: IToAIUnitStateOptions,
): IAIUnitState {
  return {
    ...projectAIUnit(
      unit,
      weapons.map((weapon) => withFireModes(weapon, unit)),
      gunnery,
      unit.ammo,
      options?.opening,
    ),
    ...(options?.hasJustStood === true && unit.prone !== true
      ? { hasJustStood: true }
      : {}),
    ...(options?.mission?.kind === 'convoy' &&
    options.mission.exit?.unitIds.includes(unit.id)
      ? { quarry: true }
      : {}),
    // Both voluntary retreat and forced withdrawal use edge-directed movement.
    isRetreating: unit.isRetreating || unit.isWithdrawing,
    retreatTargetEdge: unit.retreatTargetEdge,
  };
}
