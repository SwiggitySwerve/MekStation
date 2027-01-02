import type {
  IGameCreatedPayload,
  IGameUnit,
  IHexCoordinate,
} from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';
import {
  battleHalfWidthSchema,
  battleRadiusSchema,
} from '@/types/gameplay/BattleLimits';
import { itemAt } from '@/utils/indexed';

import { battleRuleEnabled, readBattleOpening } from './battleOpening';
import { battleSides, isFreeForAll } from './battleSides';
import {
  boardHexes,
  boardOfBattle,
  isOnBoard,
  type IBoardSize,
} from './boardShape';
import {
  OPPONENT_DEPLOY_ROW,
  PLAYER_DEPLOY_ROW,
  rowsFromFront,
} from './deployRows';
import {
  facingMiddle,
  freeForAllPlacements,
  nearestHex,
} from './freeForAllPlacement';
import { createInitialUnitState } from './gameState/initialization';
import { coordToKey } from './hexMath';
import {
  isGroundedDropShipOccupant,
  isMovementOccupant,
} from './movement/stacking';
import { isSpare, slotOfUnit } from './spareUnits';
import { groundedDropShipFootprint, isDropShipUnit } from './unitFootprint';

/** A unit's deploy hex and facing at GameCreated. */
export interface IDeployPlacement {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
}

/**
 * How a unit holds the board at GameCreated: a grounded DropShip covers
 * its seven-hex footprint, another live ground unit its own hex, and any
 * other unit (airborne, carried, off the field) shares no ground hex.
 */
export type DeployOccupancy = 'footprint' | 'ground' | 'clear';

/** Every projection selects deployment semantics from the same verified producer. */
export function readBattleDeployment(input: IGameCreatedPayload): {
  readonly payload: IGameCreatedPayload;
  readonly placements: readonly IDeployPlacement[];
  readonly campaignDeployment: boolean;
} {
  const payload = readBattleOpening(input);
  const campaignDeployment = battleRuleEnabled(payload, 'campaignDeployment');
  const placements = deployPlacementsFor(
    payload.units,
    campaignDeployment || isFreeForAll(battleSides(payload.units))
      ? boardOfBattle(payload.config)
      : undefined,
    deployOccupancyFor(payload),
    payload.config?.deployRow,
  );
  return { payload, placements, campaignDeployment };
}

/**
 * Openings of alternating turns only (`sequencedTurns`: producer 4, or 5 in that
 * order): the occupancy of each unit
 * when at least one starts as a grounded DropShip, else undefined so the
 * placement of six-phase battles and every single-hex group stay unchanged. The
 * identity comes from the unit's own initial state, read by the movement
 * occupancy owner.
 */
export function deployOccupancyFor(
  payload: IGameCreatedPayload,
): readonly DeployOccupancy[] | undefined {
  if (
    !battleRuleEnabled(payload, 'sequencedTurns') ||
    !payload.units.some(isDropShipUnit)
  )
    return undefined;
  const campaignDeployment = battleRuleEnabled(payload, 'campaignDeployment');
  const occupancy = payload.units.map((unit): DeployOccupancy => {
    const state = createInitialUnitState(
      unit,
      { q: 0, r: 0 },
      Facing.North,
      payload.config?.neuralInterfaceMode,
      campaignDeployment ? unit.campaignCondition : undefined,
    );
    if (isGroundedDropShipOccupant(state)) return 'footprint';
    return isMovementOccupant(state) ? 'ground' : 'clear';
  });
  return occupancy.includes('footprint') ? occupancy : undefined;
}

/**
 * Returns one deploy placement per unit, in the order given: Player units
 * on row PLAYER_DEPLOY_ROW (+5) facing North, every other side on row
 * OPPONENT_DEPLOY_ROW (-5) facing South, and q = the unit's index among
 * the units of its own side so far, minus 2. Development battles keep
 * every legal placement and fit overflow on the same half of the `board` given.
 * More than two sides stand on a ring instead (`freeForAllPlacements`).
 * With `deployRow`
 * (recorded when a match hides information, see `hiddenDeployRow`, and for every
 * rectangle) the sides stand on rows +/-deployRow instead, in the middle of the
 * row; on a rectangle spread over its middle half (`eastInLine`).
 * A unit whose opening records a `startHex` stands there instead
 * (`startHexes.ts`). A unit that starts inside another takes no place of its own
 * and has that of its carrier; a sandbox spare takes none either and has that of
 * the unit it is a copy of. The engine's GameCreated
 * reducer, the replay hex-map projection and the fog view model (for a
 * contact never observed) all place units with it.
 */
export function deployPlacementsFor(
  units: readonly (Pick<IGameUnit, 'side' | 'startHex'> &
    Partial<Pick<IGameUnit, 'id' | 'aboard' | 'arrivesOnTurn'>>)[],
  board?: IBoardSize,
  occupancy?: readonly DeployOccupancy[],
  deployRow?: number,
): readonly IDeployPlacement[] {
  const standing = units.filter(takesPlace);
  if (standing.length < units.length) {
    const placed = deployPlacementsFor(
      standing,
      board,
      occupancy?.filter((_, index) => takesPlace(itemAt(units, index))),
      deployRow,
    );
    const at = new Map(standing.map(({ id }, index) => [id, index]));
    return units.map((unit) => {
      const holder =
        unit.aboard?.carrierId ??
        (takesPlace(unit) ? unit.id : slotOfUnit(unit.id!));
      return itemAt(placed, at.get(holder)!);
    });
  }
  const usual = usualPlacements(units, board, occupancy, deployRow);
  if (units.every(({ startHex }) => startHex === undefined)) return usual;
  const ring = isFreeForAll(battleSides(units));
  return usual.map((placement, index) => {
    const { startHex } = itemAt(units, index);
    if (!startHex) return placement;
    return {
      position: startHex,
      facing: ring ? facingMiddle(startHex) : placement.facing,
    };
  });
}

/** Whether a unit needs a start hex of its own: not one aboard, nor a spare. */
export function takesPlace({
  aboard,
  arrivesOnTurn,
}: Partial<Pick<IGameUnit, 'aboard' | 'arrivesOnTurn'>>): boolean {
  return !aboard && !isSpare({ turn: arrivesOnTurn });
}

/**
 * Hexes east of the middle for a unit in a line of `count` on the start row of a
 * rectangle: evenly over the middle half of the row, 1 hex apart at the least
 * and never more than a sixth of the row.
 */
function eastInLine(col: number, count: number, halfWidth: number): number {
  const apart = Math.max(1, Math.floor(halfWidth / Math.max(3, count - 1)));
  return (col - (count - 1) / 2) * apart;
}

/** The start hexes by side and order alone, whatever the ground is. */
function usualPlacements(
  units: readonly Pick<IGameUnit, 'side'>[],
  board?: IBoardSize,
  occupancy?: readonly DeployOccupancy[],
  deployRow?: number,
): readonly IDeployPlacement[] {
  if (isFreeForAll(battleSides(units))) {
    if (board?.halfWidth !== undefined)
      throw new Error('More than two sides need a hexagonal map.');
    return freeForAllPlacements(
      units,
      battleRadiusSchema.parse(board?.radius),
      occupancy,
      deployRow,
    );
  }
  const players = units.filter(({ side }) => side === GameSide.Player).length;
  let playerIndex = 0;
  let opponentIndex = 0;
  const preferred = units.map((unit) => {
    const isPlayer = unit.side === GameSide.Player;
    const col = isPlayer ? playerIndex++ : opponentIndex++;
    const row = isPlayer ? PLAYER_DEPLOY_ROW : OPPONENT_DEPLOY_ROW;
    const r = deployRow === undefined ? row : Math.sign(row) * deployRow;
    // The middle column of row r is -r / 2.
    const middle = deployRow === undefined ? 0 : Math.trunc(r / 2);
    const count = isPlayer ? players : units.length - players;
    return {
      position: {
        q:
          board?.halfWidth === undefined
            ? col - 2 - middle
            : Math.round(eastInLine(col, count, board.halfWidth) - r / 2),
        r,
      },
      facing: isPlayer ? Facing.North : Facing.South,
    };
  });
  if (board === undefined) return preferred;
  const size = {
    radius: battleRadiusSchema.parse(board.radius),
    halfWidth: battleHalfWidthSchema.optional().parse(board.halfWidth),
  };
  if (occupancy?.includes('footprint'))
    return placeFootprints(preferred, size, occupancy);
  const onBoard = ({ position }: IDeployPlacement) => isOnBoard(size, position);
  if (preferred.every(onBoard)) return preferred;
  const occupied = new Set(
    preferred.filter(onBoard).map(({ position }) => coordToKey(position)),
  );
  const candidates = boardHexes(size);
  return preferred.map((placement) => {
    if (onBoard(placement)) return placement;
    const best = nearestHex(
      candidates,
      placement.position,
      (candidate) =>
        candidate.r * placement.position.r > 0 &&
        !occupied.has(coordToKey(candidate)),
    );
    if (!best) throw new Error(NO_ROOM);
    occupied.add(coordToKey(best));
    return { ...placement, position: best };
  });
}

const NO_ROOM = 'Force does not fit its deployment zone';

/**
 * Producer 4 placement with grounded DropShips. A grounded DropShip may
 * stand only where every one of its seven hexes is on the board and holds
 * no other unit (pinned MegaMek 48fcb2f64,
 * `megamek/src/megamek/common/units/Dropship.java:224-260`
 * `isLocationProhibited`; footprint `Dropship.java:581-589`). Each ship
 * also stays wholly inside its side's deployment half. Ships take the
 * nearest such centre to their preferred hex, first avoiding every
 * single-hex unit's preferred on-board hex, then (bounded fallback)
 * avoiding only other ships and moving the displaced units. Every unit
 * keeps a distinct position; units that do not stand on the ground may
 * share a ship's outer hexes.
 */
function placeFootprints(
  preferred: readonly IDeployPlacement[],
  size: IBoardSize,
  occupancy: readonly DeployOccupancy[],
): readonly IDeployPlacement[] {
  const candidates = boardHexes(size);
  const inZone = (hex: IHexCoordinate, side: number) =>
    isOnBoard(size, hex) && rowsFromFront(side, hex) > 0;
  const wanted = (index: number) => itemAt(preferred, index).position;
  const sideOf = (index: number) => Math.sign(wanted(index).r);
  const ships = occupancy.flatMap((kind, index) =>
    kind === 'footprint' ? [index] : [],
  );
  const singles = occupancy.flatMap((kind, index) =>
    kind === 'footprint' ? [] : [index],
  );
  const keptSingles = singles.filter((index) =>
    inZone(wanted(index), sideOf(index)),
  );

  const placeShips = (avoidSingles: boolean) => {
    const positions = new Set<string>();
    const ground = new Set<string>();
    if (avoidSingles)
      for (const index of keptSingles) {
        const key = coordToKey(wanted(index));
        positions.add(key);
        if (occupancy[index] === 'ground') ground.add(key);
      }
    const centers = new Map<number, IHexCoordinate>();
    for (const index of ships) {
      const side = sideOf(index);
      const fits = (hex: IHexCoordinate) => {
        const footprint = groundedDropShipFootprint(hex);
        return (
          !positions.has(coordToKey(hex)) &&
          footprint.every(
            (cell) => inZone(cell, side) && !ground.has(coordToKey(cell)),
          )
        );
      };
      const best = nearestHex(candidates, wanted(index), fits);
      if (!best) return undefined;
      centers.set(index, best);
      positions.add(coordToKey(best));
      for (const cell of groundedDropShipFootprint(best))
        ground.add(coordToKey(cell));
    }
    return centers;
  };
  const centers = placeShips(true) ?? placeShips(false);
  if (!centers) throw new Error(NO_ROOM);

  const positions = new Set<string>();
  const ground = new Set<string>();
  for (const hex of centers.values()) {
    positions.add(coordToKey(hex));
    for (const cell of groundedDropShipFootprint(hex))
      ground.add(coordToKey(cell));
  }
  const free = (index: number, hex: IHexCoordinate) =>
    !positions.has(coordToKey(hex)) &&
    (occupancy[index] !== 'ground' || !ground.has(coordToKey(hex)));
  const take = (index: number, hex: IHexCoordinate) => {
    positions.add(coordToKey(hex));
    if (occupancy[index] === 'ground') ground.add(coordToKey(hex));
    return hex;
  };
  const placed = new Map<number, IHexCoordinate>(centers);
  for (const index of keptSingles) {
    const hex = wanted(index);
    if (free(index, hex)) placed.set(index, take(index, hex));
  }
  for (const index of singles) {
    if (placed.has(index)) continue;
    const side = sideOf(index);
    const best = nearestHex(
      candidates,
      wanted(index),
      (hex) => rowsFromFront(side, hex) > 0 && free(index, hex),
    );
    if (!best) throw new Error(NO_ROOM);
    placed.set(index, take(index, best));
  }
  return preferred.map((placement, index) => ({
    ...placement,
    position: placed.get(index)!,
  }));
}
