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

/** Terrain without which a hex is clear (Terrains.java:704-709). */
const BASE_TERRAIN: ReadonlySet<TerrainType> = new Set([
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.Water,
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Sand,
  TerrainType.PlantedField,
  TerrainType.HeavyIndustrial,
  TerrainType.Building,
]);
const PAVED: ReadonlySet<TerrainType> = new Set([
  TerrainType.Pavement,
  TerrainType.Road,
  TerrainType.Bridge,
]);

/** A road, a bridge or pavement carries it whatever else is there. */
export const isPaved = (features: readonly ITerrainFeature[]): boolean =>
  features.some(({ type }) => PAVED.has(type));

/** Nothing but level ground in the hex (Hex.java:710-731). */
export const isClear = (features: readonly ITerrainFeature[]): boolean =>
  !features.some(({ type }) => BASE_TERRAIN.has(type));

/** Hexes it needs to come to a halt (IAero.java:727-732). */
export const landingLength = ({
  stol,
  vstol,
}: Pick<IAerospaceCombatState, 'stol' | 'vstol'>): number =>
  stol || vstol ? 5 : 8;

/** Hexes it needs to get into the air (IAero.java:720-725). */
export const takeOffLength = ({
  stol,
  vstol,
}: Pick<IAerospaceCombatState, 'stol' | 'vstol'>): number =>
  stol || vstol ? 10 : 20;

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

/** Why an order over `strip` is refused. */
export const runwayRefusal = (
  strip: readonly IHexCoordinate[],
  { hex, what }: IRunwayObstacle,
): string =>
  `It needs ${strip.length} hexes ahead, and at hex ${strip.indexOf(hex) + 1} ${what}`;

/**
 * The first hex of `strip` that `unit` cannot slide over, and why. Only a
 * take-off needs clear or paved ground.
 */
export function firstObstacle(
  unit: IUnitGameState,
  strip: readonly IHexCoordinate[],
  units: readonly IUnitGameState[],
  grid: IHexGrid,
  takesOff = false,
): IRunwayObstacle | undefined {
  const level = getHex(grid, unit.position)?.elevation;
  for (const hex of strip) {
    if (!isInBounds(grid, hex)) return { hex, what: 'the map ends' };
    const features = featuresAt(grid, hex);
    if (features.some(({ type }) => type === TerrainType.Building))
      return { hex, what: 'a building is in the way' };
    if (groundUnitsAt(units, hex, unit.id).length > 0)
      return { hex, what: 'a unit is in the way' };
    if (takesOff && !isPaved(features) && !isClear(features))
      return { hex, what: 'the ground is not clear' };
    if (getHex(grid, hex)?.elevation !== level)
      return { hex, what: 'the ground changes level' };
  }
  return undefined;
}
