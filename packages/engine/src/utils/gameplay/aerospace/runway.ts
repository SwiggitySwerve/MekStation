/**
 * The ground an aircraft slides over when it lands or takes off, and what is in
 * its way there (MegaMek 48fcb2f64 IAero.java:720-732, :850-945).
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import type { IOrderLog } from '../orderLog';
import type { IAerospaceCombatState } from './state';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import { getHex, isInBounds } from '../hexGrid';
import { hexEquals, hexNeighbor } from '../hexMath';
import { isMovementOccupant } from '../movement/stacking';
import { enemiesKnownTo } from '../orderSight';
import { terrainFeaturesFromString } from '../terrainEncoding';

export function featuresAt(
  grid: IHexGrid,
  hex: IHexCoordinate,
): readonly ITerrainFeature[] {
  return terrainFeaturesFromString(getHex(grid, hex)?.terrain ?? '');
}

/** Hexes it needs to come to a halt (IAero.java:727-732). */
export const landingLength = ({
  stol,
  vstol,
}: Pick<IAerospaceCombatState, 'stol' | 'vstol'>): number =>
  stol || vstol ? 5 : 8;

/** The `length` hexes in front of `from`, the nearest first. */
export function hexesAhead(
  { facing }: Pick<IUnitGameState, 'facing'>,
  from: IHexCoordinate,
  length: number,
): readonly IHexCoordinate[] {
  const hexes: IHexCoordinate[] = [];
  let hex = from;
  for (let index = 0; index < length; index++) {
    hex = hexNeighbor(hex, facing);
    hexes.push(hex);
  }
  return hexes;
}

/** Water an aircraft that stops here is lost in; ice carries it (:938-945). */
export function isOpenWater(grid: IHexGrid, hex: IHexCoordinate): boolean {
  const features = featuresAt(grid, hex);
  return (
    features.some(
      ({ type, level }) => type === TerrainType.Water && level > 0,
    ) && !features.some(({ type }) => type === TerrainType.Ice)
  );
}

export function groundUnitsAt(
  units: readonly IUnitGameState[],
  hex: IHexCoordinate,
  exceptId: string,
): readonly IUnitGameState[] {
  return units.filter(
    (unit) =>
      unit.id !== exceptId &&
      hexEquals(unit.position, hex) &&
      isMovementOccupant(unit) &&
      isRepresentedAerospaceAirborne(unit) !== true,
  );
}

/**
 * The units an order of `unit` may be refused for: its own side and the enemies
 * that side sees, so that a refusal never gives a hidden one away.
 */
export function unitsKnownTo(
  log: IOrderLog,
  unit: IUnitGameState,
): readonly IUnitGameState[] {
  return [
    ...Object.values(log.currentState.units).filter(
      ({ side }) => side === unit.side,
    ),
    ...enemiesKnownTo(log, unit),
  ];
}

export interface IRunwayObstacle {
  readonly hex: IHexCoordinate;
  /** What is there, as a player reads it. */
  readonly what: string;
}

/** The first hex of `strip` that `unit` cannot slide over, and why. */
export function firstObstacle(
  unit: IUnitGameState,
  strip: readonly IHexCoordinate[],
  units: readonly IUnitGameState[],
  grid: IHexGrid,
): IRunwayObstacle | undefined {
  const level = getHex(grid, unit.position)?.elevation;
  for (const hex of strip) {
    if (!isInBounds(grid, hex)) return { hex, what: 'the map ends' };
    if (featuresAt(grid, hex).some(({ type }) => type === TerrainType.Building))
      return { hex, what: 'a building is in the way' };
    if (groundUnitsAt(units, hex, unit.id).length > 0)
      return { hex, what: 'a unit is in the way' };
    if (getHex(grid, hex)?.elevation !== level)
      return { hex, what: 'the ground changes level' };
  }
  return undefined;
}
