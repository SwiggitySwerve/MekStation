/**
 * Where the units of a new battle start when their start hex is impossible.
 * Such a unit takes the nearest hex it can start in, on its own half of the
 * board. MegaMek asks the same of a hex before a unit may deploy there
 * (48fcb2f64 AllowedDeploymentHelper.java:92,131, `isLocationProhibited`), but
 * lets the player choose. The rules on deep water (only what floats starts on
 * it), buildings and rocks with no way down are MekStation's own, since here
 * nobody chose the hex.
 *
 * A force too wide for its row stands in ranks instead (`ranks`).
 *
 * The hex is worked out once, when the battle is created, and recorded on the
 * unit. A battle recorded before this has none and keeps its start hexes.
 */
import type {
  IGameCreatedPayload,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  MovementTravelMode,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { itemAt } from '@/utils/indexed';

import type { IMovementCostContext } from './movement/costContext';

import { isFreeForAll, battleSides } from './battleSides';
import { type IDeployPlacement, readBattleDeployment } from './deployPlacement';
import { PLAYER_DEPLOY_ROW } from './deployRows';
import { nearestHex } from './freeForAllPlacement';
import { createInitialUnitState } from './gameState/initialization';
import { getHex } from './hexGrid';
import { coordToKey, hexesInRange, hexNeighbors } from './hexMath';
import { maximumBuildingHeight } from './lineOfSight.terrain';
import { getMovementStepCostBreakdown } from './movement/calculations';
import {
  isGroundedDropShipOccupant,
  isMovementOccupant,
} from './movement/stacking';
import { terrainFeaturesFromTag } from './movement/terrainFeatureQueries';
import { isWaterDepthCostExemptMotive } from './movement/terrainRules';
import { vehicleTerrainFacts } from './movement/vehicleTerrain';
import { createGridFromHexTerrain } from './sessionTerrain';
import { groundedDropShipFootprint, isDropShipUnit } from './unitFootprint';

interface IStarter {
  readonly movementType: MovementTravelMode;
  readonly context: IMovementCostContext;
  readonly infantry: boolean;
  /** Levels above the ground. */
  readonly altitude: number;
}

/** How the unit moves on the ground, from what the opening records of it. */
function starterOf(unit: IGameUnit): IStarter {
  const infantry =
    unit.unitType === UnitType.INFANTRY ||
    unit.unitType === UnitType.BATTLE_ARMOR;
  const movementType = (unit.movementMode ??
    unit.motionType?.toLowerCase() ??
    'walk') as MovementTravelMode;
  return {
    movementType,
    infantry,
    altitude: unit.vehicleInit?.altitude ?? unit.protoMechInit?.altitude ?? 0,
    context: {
      ...(unit.terrainGear?.includes('amphibious') && {
        waterCapability: { fullyAmphibious: true },
      }),
      pilotAbilities: unit.abilities,
      vehicleTerrain: vehicleTerrainFacts(unit),
      ...(infantry &&
        (movementType === 'walk'
          ? { movementTerrainProfile: 'infantry' as const }
          : { pavementRoadBonusProfile: 'tacops_infantry' as const })),
    },
  };
}

/**
 * The unit may be in this hex by its own movement rules, not under water or
 * inside a building, and one step can take it out again. Infantry may be inside
 * a building; a flying unit may be level with its roof or higher.
 */
function canStartIn(
  grid: IHexGrid,
  hex: IHexCoordinate,
  { movementType, context, infantry, altitude }: IStarter,
): boolean {
  const features = terrainFeaturesFromTag(getHex(grid, hex)?.terrain ?? '');
  const has = (type: TerrainType, level = 1) =>
    features.some((feature) => feature.type === type && feature.level >= level);
  if (!infantry && maximumBuildingHeight(features) > altitude) return false;
  const underWater =
    has(TerrainType.Water, 2) &&
    !has(TerrainType.Ice) &&
    !has(TerrainType.Bridge) &&
    !isWaterDepthCostExemptMotive(movementType) &&
    !context.waterCapability?.fullyAmphibious;
  if (underWater) return false;
  const blocked = (to: IHexCoordinate, from?: IHexCoordinate) =>
    getMovementStepCostBreakdown(grid, to, movementType, from, context)
      .blockedReason !== undefined;
  return !blocked(hex) && hexNeighbors(hex).some((next) => !blocked(next, hex));
}

/**
 * A grounded DropShip needs all seven hexes free of woods, rough, water,
 * rubble, deep snow and buildings, like a wheeled vehicle, and no more than one
 * level apart (Dropship.java:224-300, IAero.java:1030-1040).
 */
function canLandOn(grid: IHexGrid, center: IHexCoordinate): boolean {
  const cells = groundedDropShipFootprint(center);
  const wheeled: IStarter = {
    movementType: 'wheeled',
    context: {},
    infantry: false,
    altitude: 0,
  };
  const levels = cells.map((cell) => getHex(grid, cell)?.elevation ?? Infinity);
  return (
    Math.max(...levels) - Math.min(...levels) <= 1 &&
    cells.every((cell) => canStartIn(grid, cell, wheeled))
  );
}

/** The hexes a unit covers when it starts in one, and whether it may. */
export function startNeeds(
  grid: IHexGrid,
  unit: IGameUnit,
  state: IUnitGameState,
) {
  const starter = starterOf(unit);
  const ship = isGroundedDropShipOccupant(state);
  return {
    ship,
    cells: (hex: IHexCoordinate) =>
      ship ? groundedDropShipFootprint(hex) : [hex],
    // A unit in the air or carried by another stands on no hex.
    allows: (hex: IHexCoordinate) =>
      !isMovementOccupant(state) ||
      (ship ? canLandOn(grid, hex) : canStartIn(grid, hex, starter)),
  };
}

/**
 * A force that does not fit on its row from the usual first hex. Placed one by
 * one, the rest would follow the map's edge round the corner to the enemy. It
 * stands in ranks instead, each filled from its middle: on its row, then behind
 * it, and in front only when the board ends. Returns the hexes by the unit's
 * index in `placements`, for the units that move.
 */
export function rankHexes(
  placements: readonly IDeployPlacement[],
  mapRadius: number,
  deployRow = PLAYER_DEPLOY_ROW,
): ReadonlyMap<number, IHexCoordinate> {
  const board = hexesInRange({ q: 0, r: 0 }, mapRadius);
  // The usual row, or the edge of a board that ends before it.
  const row = Math.min(deployRow, mapRadius);
  const starts = new Map<number, IHexCoordinate>();
  for (const side of [1, -1]) {
    const force = [...placements.keys()].filter(
      (index) => itemAt(placements, index).position.r * side > 0,
    );
    const rows = force.map((index) => itemAt(placements, index).position.r);
    if (new Set(rows).size <= 1) continue;
    const depth = ({ r }: IHexCoordinate) => {
      const behind = r * side - row;
      return behind >= 0 ? behind : mapRadius - behind;
    };
    const fromMiddle = ({ q, r }: IHexCoordinate) => Math.abs(q + r / 2);
    const places = board
      .filter(({ r }) => r * side > 0)
      .toSorted((a, b) => depth(a) - depth(b) || fromMiddle(a) - fromMiddle(b));
    force.forEach((index, at) => starts.set(index, itemAt(places, at)));
  }
  return starts;
}

/** The units, each with its hex in the ranks where its force needs them. */
function ranks(
  payload: IGameCreatedPayload,
  units: readonly IGameUnit[],
): readonly IGameUnit[] {
  if (isFreeForAll(battleSides(units)) || units.some(isDropShipUnit))
    return units;
  const { placements, campaignDeployment } = readBattleDeployment({
    ...payload,
    units,
  });
  if (!campaignDeployment) return units;
  // A unit that arrives later needs no place yet.
  const present = [...units.keys()].filter(
    (index) => !itemAt(units, index).arrivesOnTurn,
  );
  const hexes = rankHexes(
    present.map((index) => itemAt(placements, index)),
    payload.config.mapRadius,
    payload.config.deployRow,
  );
  const starts = new Map(
    [...hexes].map(([at, hex]) => [itemAt(present, at), hex]),
  );
  return units.map((unit, index) => {
    const startHex = starts.get(index);
    return startHex ? { ...unit, startHex } : unit;
  });
}

/** The opening's units, each with the hex it starts in where that had to move. */
export function withStartHexes(
  payload: IGameCreatedPayload,
): readonly IGameUnit[] {
  // A unit inside another stands nowhere: it takes no hex from anybody.
  const standing = payload.units.filter(({ aboard }) => !aboard);
  if (standing.length < payload.units.length) {
    const placed = new Map(
      withStartHexes({ ...payload, units: standing }).map((unit) => [
        unit.id,
        unit,
      ]),
    );
    return payload.units.map((unit) => placed.get(unit.id) ?? unit);
  }
  const units = ranks(
    payload,
    payload.units.map(({ startHex: _, ...unit }) => unit),
  );
  if (!payload.hexTerrain?.length) return units;

  const { mapRadius } = payload.config;
  const grid = createGridFromHexTerrain(mapRadius, payload.hexTerrain);
  const { placements } = readBattleDeployment({ ...payload, units });
  const facts = units.map((unit, index) => {
    const { position, facing } = itemAt(placements, index);
    const state = createInitialUnitState(unit, position, facing);
    return { position, ...startNeeds(grid, unit, state) };
  });
  const misplaced = [...facts.keys()].filter((index) => {
    const { position, allows } = itemAt(facts, index);
    return getHex(grid, position) !== undefined && !allows(position);
  });
  if (misplaced.length === 0) return units;

  // Mines do not count: to avoid a hidden one would show where it lies, and only
  // a step into its hex sets it off (`minefields/mineEntry.ts`).
  const taken = new Set<string>();
  const hold = (index: number, hex: IHexCoordinate) => {
    for (const cell of itemAt(facts, index).cells(hex))
      taken.add(coordToKey(cell));
  };
  facts.forEach(({ position }, index) => {
    if (!misplaced.includes(index)) hold(index, position);
  });
  const board = hexesInRange({ q: 0, r: 0 }, mapRadius);
  const halves = !isFreeForAll(battleSides(units));
  const startHexes = new Map<number, IHexCoordinate>();
  // Ships first: they need seven free hexes together.
  const order = misplaced.toSorted(
    (a, b) => Number(itemAt(facts, b).ship) - Number(itemAt(facts, a).ship),
  );
  for (const index of order) {
    const { position, cells, allows } = itemAt(facts, index);
    const best = nearestHex(
      board,
      position,
      (hex) =>
        cells(hex).every(
          (cell) =>
            getHex(grid, cell) !== undefined &&
            !taken.has(coordToKey(cell)) &&
            (!halves || cell.r * position.r > 0),
        ) && allows(hex),
    );
    // A board with no such hex leaves the unit where it was.
    if (best) startHexes.set(index, best);
    hold(index, best ?? position);
  }
  return units.map((unit, index) => {
    const startHex = startHexes.get(index);
    return startHex ? { ...unit, startHex } : unit;
  });
}
