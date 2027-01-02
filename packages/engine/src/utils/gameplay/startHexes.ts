/**
 * Where the units of a new battle start when their start hex is impossible, or
 * shuts a unit that walks or drives in. Such a unit takes the nearest hex it can
 * start in, and get away from, on its own side of the board. MegaMek asks of a hex, too,
 * that the unit may be in it before it may deploy there
 * (48fcb2f64 AllowedDeploymentHelper.java:92,131, `isLocationProhibited`), but
 * lets the player choose. The rules on deep water (only what floats starts on
 * it), buildings and places with no way out are MekStation's own, since here
 * nobody chose the hex.
 *
 * A force too wide for its row stands in ranks instead (`ranks`).
 *
 * A battle that asks for open starts (`preferOpenStarts`, MekStation's own
 * wish, for generated ground) also moves a unit out of water and woods, when
 * an open hex lies within `OPEN_REACH`. A bridge is open ground, so a convoy
 * stays on its road. On a rectangle, whose row can end up a cliff, it also
 * brings down a unit that would stand far above its own force (`heightLimits`).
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
import { boardHexes, boardOfBattle, type IBoardSize } from './boardShape';
import {
  type IDeployPlacement,
  readBattleDeployment,
  takesPlace,
} from './deployPlacement';
import { PLAYER_DEPLOY_ROW, rowsFromFront, rowWithin } from './deployRows';
import { isFoliage } from './foliage';
import { nearestHex } from './freeForAllPlacement';
import { createInitialUnitState } from './gameState/initialization';
import { getHex } from './hexGrid';
import { coordToKey, hexDistance, hexNeighbors } from './hexMath';
import { maximumBuildingHeight } from './lineOfSight.terrain';
import { getMovementStepCostBreakdown } from './movement/calculations';
import {
  isGroundedDropShipOccupant,
  isMovementOccupant,
} from './movement/stacking';
import { terrainFeaturesFromTag } from './movement/terrainFeatureQueries';
import { isWaterDepthCostExemptMotive } from './movement/terrainRules';
import { vehicleTerrainFacts } from './movement/vehicleTerrain';
import { openingGrid } from './sessionTerrain';
import { hasSPA } from './spaModifiers/canonicalize';
import { groundedDropShipFootprint, isDropShipUnit } from './unitFootprint';
import { DEFAULT_SENSOR_RANGE } from './visibility';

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
      ...(infantry &&
        hasSPA(unit.abilities ?? [], 'pl_glider') && {
          infantryTraits: { glides: true },
        }),
      vehicleTerrain: vehicleTerrainFacts(unit),
      ...(infantry &&
        (movementType === 'walk'
          ? { movementTerrainProfile: 'infantry' as const }
          : { pavementRoadBonusProfile: 'tacops_infantry' as const })),
    },
  };
}

/** A bridge, or else neither water, of any depth, nor woods or jungle. */
function isOpenGround(grid: IHexGrid, hex: IHexCoordinate): boolean {
  const features = terrainFeaturesFromTag(getHex(grid, hex)?.terrain ?? '');
  return (
    features.some((feature) => feature.type === TerrainType.Bridge) ||
    !features.some(
      (feature) => feature.type === TerrainType.Water || isFoliage(feature),
    )
  );
}

/** How far a unit goes from its start to get out of water or woods. */
const OPEN_REACH = 3;

/** How many levels a unit may start above the middle unit of its force. */
const ABOVE_FORCE = 3;

/**
 * The highest level a unit of each side may start at on a rectangle: that of
 * the middle unit of its force, by height, and `ABOVE_FORCE` more. A hexagon has
 * no limit: part of a force there may start on the rim of a canyon.
 */
function heightLimits(
  grid: IHexGrid,
  { halfWidth }: IBoardSize,
  units: readonly IGameUnit[],
  placements: readonly IDeployPlacement[],
): (side: IGameUnit['side']) => number {
  if (halfWidth === undefined) return () => Infinity;
  const limits = new Map(
    Array.from(new Set(units.map(({ side }) => side)), (side) => {
      const levels = placements
        .filter((_, index) => itemAt(units, index).side === side)
        .map(({ position }) => getHex(grid, position)?.elevation ?? 0)
        .toSorted((a, b) => a - b);
      const middle = itemAt(levels, (levels.length - 1) >> 1);
      return [side, middle + ABOVE_FORCE];
    }),
  );
  return (side) => limits.get(side) ?? Infinity;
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

const GROUND_BOUND: ReadonlySet<string> = new Set([
  'walk',
  'tracked',
  'wheeled',
  'hover',
]);

/**
 * Whether a unit that walks or drives can get from this hex to a good part of
 * the map:
 * the hexes it can reach are at least half as many as those of the largest
 * connected ground. Of two banks of a river each will do; a clearing in heavy
 * woods will not, and nor will a ledge it cannot climb from. Jumping is not
 * counted. Units that move in any other way are not checked, nor is a platoon
 * with glider wings, which drops off any height.
 */
function waysOut(
  grid: IHexGrid,
  { movementType, context }: IStarter,
): (hex: IHexCoordinate) => boolean {
  if (!GROUND_BOUND.has(movementType) || context.infantryTraits?.glides)
    return () => true;
  const enters = (to: IHexCoordinate, from?: IHexCoordinate) =>
    getHex(grid, to) !== undefined &&
    getMovementStepCostBreakdown(grid, to, movementType, from, context)
      .blockedReason === undefined;
  const grounds = new Map<string, { size: number }>();
  let largest = 0;
  for (const { coord } of grid.hexes.values()) {
    if (grounds.has(coordToKey(coord)) || !enters(coord)) continue;
    const ground = { size: 1 };
    grounds.set(coordToKey(coord), ground);
    const reached = [coord];
    for (const hex of reached)
      for (const next of hexNeighbors(hex)) {
        const key = coordToKey(next);
        if (grounds.has(key) || !enters(next, hex)) continue;
        grounds.set(key, ground);
        ground.size += 1;
        reached.push(next);
      }
    largest = Math.max(largest, ground.size);
  }
  return (hex) =>
    (grounds.get(coordToKey(hex))?.size ?? 0) * 2 >= Math.max(1, largest);
}

const WHEELED: IStarter = {
  movementType: 'wheeled',
  context: {},
  infantry: false,
  altitude: 0,
};

/** Whether wheels can go from a hex to a good part of the map: `waysOut`. */
export const wheeledGround = (grid: IHexGrid) => waysOut(grid, WHEELED);

/**
 * A grounded DropShip needs all seven hexes free of woods, rough, water,
 * rubble, deep snow and buildings, like a wheeled vehicle, and no more than one
 * level apart (Dropship.java:224-300, IAero.java:1030-1040).
 */
function canLandOn(grid: IHexGrid, center: IHexCoordinate): boolean {
  const cells = groundedDropShipFootprint(center);
  const levels = cells.map((cell) => getHex(grid, cell)?.elevation ?? Infinity);
  return (
    Math.max(...levels) - Math.min(...levels) <= 1 &&
    cells.every((cell) => canStartIn(grid, cell, WHEELED))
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
function rankHexes(
  placements: readonly IDeployPlacement[],
  size: IBoardSize,
  deployRow = PLAYER_DEPLOY_ROW,
): ReadonlyMap<number, IHexCoordinate> {
  const board = boardHexes(size);
  const row = rowWithin(deployRow, size.radius);
  const starts = new Map<number, IHexCoordinate>();
  for (const side of [1, -1]) {
    const force = [...placements.keys()].filter(
      (index) => rowsFromFront(side, itemAt(placements, index).position) > 0,
    );
    const rows = force.map((index) => itemAt(placements, index).position.r);
    if (new Set(rows).size <= 1) continue;
    const depth = (hex: IHexCoordinate) => {
      const behind = rowsFromFront(side, hex) - row;
      return behind >= 0 ? behind : size.radius - behind;
    };
    const fromMiddle = ({ q, r }: IHexCoordinate) => Math.abs(q + r / 2);
    const places = board
      .filter((hex) => rowsFromFront(side, hex) > 0)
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
    boardOfBattle(payload.config),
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

/**
 * The opening's units, each with the hex it starts in where that had to move.
 * With `preferOpenStarts` a unit in water or woods moves too, to the nearest
 * open hex within `OPEN_REACH` that it may start in, and stays when there is
 * none. One above the height limit of its force (`heightLimits`) goes as far as
 * it must to get below. A unit that had to move anyway looks for open ground
 * first, and goes above the limit only where its half has no lower hex with a way
 * out. Underwater motors mean a unit wants the water; no dry hex takes a ship or
 * a submarine.
 */
export function withStartHexes(
  payload: IGameCreatedPayload,
  preferOpenStarts = false,
): readonly IGameUnit[] {
  // A unit inside another stands nowhere, and a spare has not come: neither
  // takes a hex from anybody.
  const standing = payload.units.filter(takesPlace);
  if (standing.length < payload.units.length) {
    const placed = new Map(
      withStartHexes({ ...payload, units: standing }, preferOpenStarts).map(
        (unit) => [unit.id, unit],
      ),
    );
    return payload.units.map((unit) => placed.get(unit.id) ?? unit);
  }
  const units = ranks(
    payload,
    payload.units.map(({ startHex: _, ...unit }) => unit),
  );
  if (!payload.hexTerrain?.length) return units;

  const grid = openingGrid(payload);
  const { placements } = readBattleDeployment({ ...payload, units });
  const size = boardOfBattle(payload.config);
  const limitOf = preferOpenStarts
    ? heightLimits(grid, size, units, placements)
    : () => Infinity;
  // Units that move alike share one search of the map.
  const searched = new Map<string, ReturnType<typeof waysOut>>();
  const getsAwayFrom = (starter: IStarter) => {
    const key = JSON.stringify([
      starter.movementType,
      starter.context,
      starter.infantry,
    ]);
    const known = searched.get(key) ?? waysOut(grid, starter);
    searched.set(key, known);
    return known;
  };
  const facts = units.map((unit, index) => {
    const { position, facing } = itemAt(placements, index);
    const state = createInitialUnitState(unit, position, facing);
    const needs = startNeeds(grid, unit, state);
    const occupant = isMovementOccupant(state);
    const starter = starterOf(unit);
    const possible = needs.allows(position);
    const getsAway = occupant ? getsAwayFrom(starter) : () => true;
    const low = (hex: IHexCoordinate) =>
      needs
        .cells(hex)
        .every(
          (cell) => (getHex(grid, cell)?.elevation ?? 0) <= limitOf(unit.side),
        );
    const open = (hex: IHexCoordinate) =>
      low(hex) && needs.cells(hex).every((cell) => isOpenGround(grid, cell));
    return {
      position,
      ...needs,
      possible,
      getsAway,
      low,
      tooHigh: occupant && !low(position),
      open,
      stuck: !(possible && getsAway(position)),
      wantsOpen: preferOpenStarts && occupant && starter.movementType !== 'umu',
    };
  });
  const misplaced = [...facts.keys()].filter((index) => {
    const { position, stuck, tooHigh, wantsOpen, open } = itemAt(facts, index);
    return (
      getHex(grid, position) !== undefined &&
      (stuck || tooHigh || (wantsOpen && !open(position)))
    );
  });
  if (misplaced.length === 0) return units;

  // Mines do not count: to avoid a hidden one would show where it lies, and only
  // a step into its hex sets it off (`minefields/mineEntry.ts`).
  const taken = new Set<string>();
  const hold = (index: number, hex: IHexCoordinate) => {
    for (const cell of itemAt(facts, index).cells(hex))
      taken.add(coordToKey(cell));
  };
  // A unit that is shut in may have to stay, so its hex is not free either.
  facts.forEach(({ position, possible }, index) => {
    if (possible || !misplaced.includes(index)) hold(index, position);
  });
  const board = boardHexes(size);
  const halves = !isFreeForAll(battleSides(units));
  const nearestStart = (hex: IHexCoordinate, of: readonly number[]) =>
    Math.min(
      ...of.map((other) => hexDistance(hex, itemAt(facts, other).position)),
    );
  const places = facts.map(({ position }) => position);
  const startHexes = new Map<number, IHexCoordinate>();
  // Ships first: they need seven free hexes together.
  const order = misplaced.toSorted(
    (a, b) => Number(itemAt(facts, b).ship) - Number(itemAt(facts, a).ship),
  );
  for (const index of order) {
    const fact = itemAt(facts, index);
    const { position, cells, allows, possible, getsAway } = fact;
    const { side } = itemAt(units, index);
    const [friends, enemies] = [true, false].map((own) =>
      [...facts.keys()].filter(
        (other) => (itemAt(units, other).side === side) === own,
      ),
    ) as [number[], number[]];
    // Its half of the board; in a free-for-all, nearer to its side's starts.
    const ownGround = (hex: IHexCoordinate) =>
      halves
        ? hex.r * position.r > 0
        : nearestStart(hex, friends) <= nearestStart(hex, enemies);
    // Who starts out of sensor range (`hiddenDeployRow`) stays out of it. A
    // small map has sides within it from the start.
    const keepsApart = (hex: IHexCoordinate) =>
      payload.config.deployRow === undefined ||
      enemies.every(
        (enemy) =>
          hexDistance(hex, itemAt(places, enemy)) > DEFAULT_SENSOR_RANGE ||
          hexDistance(position, itemAt(facts, enemy).position) <=
            DEFAULT_SENSOR_RANGE,
      );
    const nearest = (suits: (hex: IHexCoordinate) => boolean) =>
      nearestHex(
        board,
        position,
        (hex) =>
          cells(hex).every(
            (cell) =>
              getHex(grid, cell) !== undefined &&
              !taken.has(coordToKey(cell)) &&
              ownGround(cell),
          ) &&
          suits(hex) &&
          allows(hex),
      );
    const openNear = fact.wantsOpen
      ? nearest(
          (hex) =>
            (fact.tooHigh || hexDistance(position, hex) <= OPEN_REACH) &&
            fact.open(hex) &&
            getsAway(hex) &&
            keepsApart(hex),
        )
      : undefined;
    // To be shut in is better than to start in sight of others.
    const leaves = (hex: IHexCoordinate) => getsAway(hex) && keepsApart(hex);
    const best =
      openNear ??
      (fact.stuck || fact.tooHigh
        ? nearest((hex) => fact.low(hex) && leaves(hex))
        : undefined) ??
      (fact.stuck
        ? (nearest(leaves) ??
          (possible ? undefined : (nearest(keepsApart) ?? nearest(() => true))))
        : undefined);
    // A board with no such hex leaves the unit where it was.
    if (best) {
      startHexes.set(index, best);
      places[index] = best;
    }
    hold(index, best ?? position);
  }
  return units.map((unit, index) => {
    const startHex = startHexes.get(index);
    return startHex ? { ...unit, startHex } : unit;
  });
}

/**
 * The units of an opening that stand, after placement, where `startNeeds`
 * refuses them: placement found no hex for them and left them there. Units
 * aboard another and units that arrive later are not asked about.
 */
export function unitsWithoutStart(
  payload: IGameCreatedPayload,
): readonly IGameUnit[] {
  const grid = openingGrid(payload);
  const { placements } = readBattleDeployment(payload);
  return payload.units.filter((unit, index) => {
    if (unit.aboard || unit.arrivesOnTurn) return false;
    const { position, facing } = itemAt(placements, index);
    const state = createInitialUnitState(unit, position, facing);
    return !startNeeds(grid, unit, state).allows(position);
  });
}
