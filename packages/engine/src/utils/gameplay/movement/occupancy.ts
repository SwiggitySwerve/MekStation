import type {
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementStackingDecision,
  IUnitGameState,
} from '@/types/gameplay';

import { coordToKey, hexNeighbors } from '../hexMath';
import { groundedDropShipFootprint } from '../unitFootprint';
import { depthUnderSurface } from './fallDrop';
import { leavesMovementOrigin } from './movementAccess';
import {
  isGroundedDropShipOccupant,
  isMovementOccupant,
  movementStackingDecision,
  type IMovementStackingUnit,
} from './stacking';

type CapabilityLookup =
  | ReadonlyMap<string, IMovementCapability>
  | ((unitId: string) => IMovementCapability | undefined | null);

type UnitCollection =
  | Readonly<Record<string, IUnitGameState>>
  | readonly IUnitGameState[];

function entry(
  unit: IUnitGameState,
  capabilities?: CapabilityLookup,
): IMovementStackingUnit {
  return {
    unit,
    capability:
      typeof capabilities === 'function'
        ? (capabilities(unit.id) ?? undefined)
        : capabilities?.get(unit.id),
  };
}

/**
 * A sequenced route out of a prone start is travelled after GET_UP. Check
 * that clearance before spending dice. Other occupants keep their actual
 * posture, and standing in place is still handled by the posture command.
 * MegaMek 48fcb2f64, MoveStep.java:2441-2446,3180-3182.
 */
function travellingActor(
  mover: IUnitGameState,
  capabilities?: CapabilityLookup,
  rules?: Pick<IGameState, 'sequencedTurns'>,
): IMovementStackingUnit {
  const standing = rules?.sequencedTurns && mover.prone;
  return entry(standing ? { ...mover, prone: false } : mover, capabilities);
}

function footprintAt(
  unit: IUnitGameState,
  at: IHexCoordinate,
): readonly IHexCoordinate[] {
  return isGroundedDropShipOccupant(unit)
    ? groundedDropShipFootprint(at)
    : [at];
}

/** The units standing on one hex; a hex is listed only when it has one. */
type StackedUnits = [IMovementStackingUnit, ...IMovementStackingUnit[]];

/** The board's live footprint index, shared with forced movement and the declaration boundary.
 */
function groundOccupantsByHex(
  units: UnitCollection,
  capabilities?: CapabilityLookup,
  grid?: IHexGrid,
) {
  const occupants = new Map<string, StackedUnits>();
  const place = (coord: IHexCoordinate, item: IMovementStackingUnit) => {
    const key = coordToKey(coord);
    if (grid && !grid.hexes.has(key)) return;
    const current = occupants.get(key);
    if (current) current.push(item);
    else occupants.set(key, [item]);
  };
  for (const unit of Object.values(units)) {
    if (!isMovementOccupant(unit)) continue;
    const item = entry(unit, capabilities);
    for (const hex of footprintAt(unit, unit.position)) place(hex, item);
  }

  return occupants;
}

function occupiedHexes(
  grid: IHexGrid,
  occupants: ReadonlyMap<string, Readonly<StackedUnits>>,
) {
  const hexes = new Map(grid.hexes);
  for (const [key, hex] of hexes) {
    const occupantId = occupants.get(key)?.[0].unit.id ?? null;
    if (occupantId !== hex.occupantId) hexes.set(key, { ...hex, occupantId });
  }
  return hexes;
}

/**
 * Mark every hex under a landed DropShip. A DropShip is never displaced, and
 * nothing is displaced into one (MegaMek 48fcb2f64, Compute.java:985-992,
 * 1025-1029). Returns the same grid when none stands on the board.
 */
export function gridWithGroundedDropShips(
  grid: IHexGrid,
  units: UnitCollection,
): IHexGrid {
  const keys = Object.values(units)
    .filter(isGroundedDropShipOccupant)
    .flatMap((ship) => groundedDropShipFootprint(ship.position))
    .map(coordToKey);
  return keys.length > 0
    ? { ...grid, groundedDropShipHexes: new Set(keys) }
    : grid;
}

export function gridForForcedMovement(
  grid: IHexGrid,
  units: UnitCollection,
): IHexGrid & Required<Pick<IHexGrid, 'displacementOccupants'>> {
  const occupants = groundOccupantsByHex(units, undefined, grid);
  const displacementOccupants = new Map<string, readonly string[]>();
  for (const [key, group] of occupants)
    displacementOccupants.set(
      key,
      group.map(({ unit }) => unit.id),
    );
  return {
    ...gridWithGroundedDropShips(grid, units),
    hexes: occupiedHexes(grid, occupants),
    movementOccupancy: undefined,
    displacementOccupants,
  };
}

/**
 * Coordinates supplied directly by a caller still need the same landing rule as
 * the map. Without `grid` every hex counts as dry, which only refuses more.
 */
export function canDeclareGroundRoute(
  state: IGameState,
  mover: IUnitGameState,
  to: IHexCoordinate,
  jumping: boolean,
  path?: readonly IHexCoordinate[],
  capabilities?: CapabilityLookup,
  grid?: IHexGrid,
): boolean {
  if (!state.sequencedTurns || !leavesMovementOrigin(mover.position, to, path))
    return true;
  const occupants = groundOccupantsByHex(state.units, capabilities);
  const actor = travellingActor(mover, capabilities, state);
  const at = (hex: IHexCoordinate) =>
    movementStackingDecision(
      actor,
      occupants.get(coordToKey(hex)) ?? [],
      state,
      grid ? depthUnderSurface(grid, hex) : 0,
    );
  if (!jumping) {
    if (!at(mover.position).canLeaveStart) return false;
    if (path?.slice(1, -1).some((hex) => !at(hex).canPassGround)) return false;
  }
  return footprintAt(mover, to).every((hex) => {
    const decision = at(hex);
    return jumping ? decision.canEndJump : decision.canEndGround;
  });
}

/**
 * Project only the supplied units (the visible subset for a fog preview).
 * Rebuild per actor from the current positions. Scalar ids remain display
 * hints. Movement uses the complete set of occupants, even on shared starts.
 * MegaMek 48fcb2f64, Compute.java:567-727, Dropship.java:581-589.
 */
export function gridWithUnitOccupants(
  grid: IHexGrid,
  units: Readonly<Record<string, IUnitGameState>> | readonly IUnitGameState[],
  mover?: IUnitGameState,
  capabilities?: CapabilityLookup,
  rules?: Pick<IGameState, 'sequencedTurns'>,
): IHexGrid {
  const occupants = groundOccupantsByHex(units, capabilities, grid);
  const hexes = occupiedHexes(grid, occupants);
  if (!mover) return { ...grid, hexes, movementOccupancy: undefined };

  const actor = travellingActor(mover, capabilities, rules);
  const byHex = new Map<string, IMovementStackingDecision>();
  for (const [key, group] of occupants) {
    const depth = depthUnderSurface(grid, hexes.get(key)!.coord);
    byHex.set(key, movementStackingDecision(actor, group, rules, depth));
  }
  if (isGroundedDropShipOccupant(mover)) {
    // The ship must be able to land in every covered hex. Check the
    // stacking limits per hex, never as a single seven-hex population.
    for (const [key, decision] of [...byHex]) {
      if (decision.canEndGround && decision.canEndJump) continue;
      const coord = hexes.get(key)!.coord;
      for (const center of hexNeighbors(coord)) {
        const id = coordToKey(center);
        if (!hexes.has(id)) continue;
        const current =
          byHex.get(id) ?? movementStackingDecision(actor, [], rules);
        byHex.set(id, {
          ...current,
          canEndGround: current.canEndGround && decision.canEndGround,
          canEndJump: current.canEndJump && decision.canEndJump,
        });
      }
    }
  }
  return {
    ...grid,
    hexes,
    movementOccupancy: {
      unitId: mover.id,
      origin: mover.position,
      byHex,
      ...(rules?.sequencedTurns ? { sequencedTurns: true as const } : {}),
    },
  };
}
