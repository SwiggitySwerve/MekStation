/**
 * Where a unit that stops in mid-move ends, when another unit is in that hex.
 * Two or more levels down onto it is a fall from above; otherwise whoever
 * makes the hex break the stacking limits is pushed on
 * (MegaMek 48fcb2f64 TWGameManager.java:9554-9690, MovePathHandler.java:3924).
 */
import {
  GamePhase,
  type Facing,
  type IFallOnUnit,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IPhysicalDisplacement,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { IUnitFall } from './unitFall';

import { type D6Roller, rollD6 } from './diceTypes';
import { pickFallTarget, rollCollision } from './fallOnUnit';
import { createUnitDestroyedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { breakWallsOfShoves } from './gameSessionForcedWall';
import { appendShovedUnitFalls } from './gameSessionPhysicalFalls';
import { appendDisplacedUnitChecks } from './gameSessionPhysicalPsrEvents';
import { coordToKey, hexNeighbor } from './hexMath';
import { appendDisplacementMines } from './minefields/sessionMines';
import { fallDropBetween, fallWaterDepth } from './movement/fallDrop';
import {
  gridForForcedMovement,
  unitsAfterDisplacements,
  unitsThatMustLeave,
} from './movement/occupancy';
import { isMovementOccupant } from './movement/stacking';
import { DFA_MISS_FALL_ROLL } from './physicalAttacks/constants';
import { computeValidDisplacement } from './physicalAttacks/displacementOutcomeValidation';
import { computeDisplacementWithDominoChain } from './physicalAttacks/displacementValidationCore';
import { unitMass } from './unitFall';

export interface ILandingPlan {
  readonly at: IHexCoordinate;
  readonly displaced: readonly IPhysicalDisplacement[];
  readonly fallOnUnit?: IFallOnUnit;
  /** How the unit's own fall differs from the one its check described. */
  readonly fall?: Partial<Pick<IUnitFall, 'drop' | 'fallRoll'>>;
  /** Units with nowhere to go (TWGameManager.java:9520-9530, 9650-9660). */
  readonly destroyed: readonly string[];
  /** The faller's own shift into a neighbouring hex after a missed collision. */
  readonly aside?: IPhysicalDisplacement;
}

export interface ILandingInput {
  readonly unitId: string;
  /** The other hex of the step: where the unit falls from, or `at` itself. */
  readonly from: IHexCoordinate;
  /** The hex the unit would end in. */
  readonly at: IHexCoordinate;
  /** Levels fallen; 0 when the unit does not fall. */
  readonly height: number;
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
}

const FACINGS: readonly Facing[] = [0, 1, 2, 3, 4, 5];

/** Plan the landing. Rolls the collision dice and a direction when it needs one. */
export function planLanding(
  session: IGameSession,
  input: ILandingInput,
): ILandingPlan {
  const { unitId, from, grid, d6Roller, height } = input;
  const faller = entryAt(session.currentState.units, unitId);
  const others = Object.values(session.currentState.units).filter(
    (unit) =>
      unit.id !== unitId &&
      unit.id !== faller.swarmedByUnitId &&
      isMovementOccupant(unit),
  );
  const standingOn = (hex: IHexCoordinate): readonly IUnitGameState[] =>
    others.filter((unit) => coordToKey(unit.position) === coordToKey(hex));
  let at = input.at;
  const displaced: IPhysicalDisplacement[] = [];
  const destroyed: string[] = [];
  if (standingOn(at).length === 0) return { at, displaced, destroyed };

  const direction =
    FACINGS.find(
      (facing) =>
        coordToKey(hexNeighbor(from, facing)) === coordToKey(input.at),
    ) ?? ((rollD6(d6Roller) - 1) as Facing);
  const landed = (hex: IHexCoordinate) => ({
    ...Object.fromEntries(others.map((unit) => [unit.id, unit])),
    [unitId]: { ...faller, position: hex, prone: true },
  });
  let fallOnUnit: IFallOnUnit | undefined;
  let fall: ILandingPlan['fall'];
  let aside: IPhysicalDisplacement | undefined;
  const target =
    height >= 2 ? pickFallTarget(standingOn(at), d6Roller) : undefined;
  if (target) {
    const collision = rollCollision(target, grid, d6Roller);
    fallOnUnit = {
      unitId,
      targetId: target.id,
      ...collision,
      damage: collision.hit
        ? height * Math.ceil(unitMass(faller, session.units) / 10)
        : 0,
    };
    if (collision.hit) {
      // It lands on its back.
      fall = { fallRoll: DFA_MISS_FALL_ROLL };
    } else {
      const beside = computeValidDisplacement(
        gridForForcedMovement(grid, landed(at)),
        unitId,
        at,
        direction,
      );
      if (!beside) {
        return {
          at,
          displaced,
          fallOnUnit,
          destroyed: [unitId],
        };
      }
      aside = { unitId, from: at, to: beside, reason: 'domino' };
      at = beside;
      fall = {
        drop: {
          height: fallDropBetween(grid, from, at)?.height ?? 0,
          waterDepth: fallWaterDepth(grid, at),
        },
      };
    }
  }

  let units: Readonly<Record<string, IUnitGameState>> = landed(at);
  const leaving = unitsThatMustLeave(
    gridForForcedMovement(grid, units),
    unitId,
    at,
  );
  for (const violator of leaving) {
    const forced = gridForForcedMovement(grid, units);
    const to = computeValidDisplacement(forced, violator, at, direction);
    const chain =
      to &&
      computeDisplacementWithDominoChain({
        grid: forced,
        unitId: violator,
        from: at,
        to,
        reason: 'push',
      });
    if (!chain) {
      destroyed.push(violator);
      const { [violator]: _lost, ...rest } = units;
      units = rest;
      continue;
    }
    for (const [index, entry] of chain.entries()) {
      if (index > 0) displaced.push(entry);
      else
        displaced.push({
          ...entry,
          reason: fallOnUnit?.hit ? 'fallen_on' : 'domino',
        });
    }
    units = unitsAfterDisplacements(units, chain);
  }
  return { at, displaced, fallOnUnit, fall, destroyed, aside };
}

/** Destroy the units the landing left nowhere to go. */
export function appendLandingLosses(
  session: IGameSession,
  plan: ILandingPlan,
): IGameSession {
  return plan.destroyed.reduce(
    (current, lost) =>
      appendEvent(
        current,
        createUnitDestroyedEvent(
          current.id,
          current.events.length,
          current.currentState.turn,
          GamePhase.Movement,
          lost,
          'impossible_displacement',
        ),
      ),
    session,
  );
}

/**
 * What the pushed units go through once the mover has landed: their rolls, the
 * fall of one shoved off a ledge, the walls they break and the mines they are pushed into.
 */
export function appendDisplacedAftermath(
  session: IGameSession,
  options: {
    readonly moverId: string;
    readonly displaced: readonly IPhysicalDisplacement[];
    readonly aside?: IPhysicalDisplacement;
    readonly grid: IHexGrid;
    readonly d6Roller: D6Roller;
  },
): IGameSession {
  const { moverId, displaced, aside, grid, d6Roller } = options;
  const shifted = aside ? [...displaced, aside] : displaced;
  if (shifted.length === 0) return session;
  let current = appendDisplacedUnitChecks(session, {
    turn: session.currentState.turn,
    phase: GamePhase.Movement,
    displacements: displaced,
    moverId,
    grid,
  });
  current = appendShovedUnitFalls(current, {
    attackerId: moverId,
    displacements: displaced,
    fallsOnUnits: [],
    d6Roller,
    grid,
  });
  current = breakWallsOfShoves(current, {
    displacements: displaced,
    moverId,
    grid,
    d6Roller,
    phase: GamePhase.Movement,
  });
  return appendDisplacementMines(current, {
    grid,
    d6Roller,
    displacements: shifted,
    phase: GamePhase.Movement,
  });
}
