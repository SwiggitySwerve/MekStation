/** Where a move that ends on its way stops, and what its unit's fall does there. */
import {
  type Facing,
  type IGameSession,
  type IHexCoordinate,
  type IMovementInterruptedPayload,
  MovementType,
} from '@/types/gameplay';

import type { IMidMove } from './gameSessionMidMoveChecks';
import type { TerrainBearingMovementStep } from './movement/terrainPsrTriggers';

import { fallOnUnitEvents } from './fallOnUnit';
import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { appendEvent } from './gameSessionEvents';
import { coordToKey, hexDistance } from './hexMath';
import { countedWhenStopped } from './movement/kindReached';
import { hexesMovedSinceGearChange } from './movement/mixedMove';
import { losesRoadBonus, mpSpentBy, roadBonusAlong } from './movement/walkedMp';
import {
  appendDisplacedAftermath,
  appendLandingLosses,
  type ILandingPlan,
  planLanding,
} from './movementLanding';

/**
 * The hexes entered, those that count as moved, the MP spent, the facing held
 * and the kind of move it counts as when the unit stops at `step`.
 */
export function walkedTo(
  move: IMidMove,
  step: TerrainBearingMovementStep,
): {
  readonly path: readonly IHexCoordinate[];
  readonly hexesMoved: number;
  readonly mpSpent: number;
  readonly facing: Facing;
  readonly counted: ReturnType<typeof countedWhenStopped> &
    Pick<IMovementInterruptedPayload, 'roadBonusLost'>;
} {
  const { declared } = move;
  if (declared.movementType === MovementType.Jump) {
    // A jump has no way: it is over before anything is rolled.
    return {
      path: declared.path ?? [declared.from, declared.to],
      hexesMoved:
        declared.hexesMoved ?? hexDistance(declared.from, declared.to),
      mpSpent: declared.mpUsed,
      facing: declared.facing,
      counted: {},
    };
  }
  const path: IHexCoordinate[] = [declared.from];
  let facing = move.fromFacing;
  for (const taken of move.steps) {
    if (taken.index > step.index) break;
    if (taken.kind === 'turn') facing = taken.toFacing;
    if (taken.kind === 'forward' || taken.kind === 'lateral')
      path.push(taken.to);
  }
  const walked = hexesMovedSinceGearChange(path, move.declared.backwardHexes);
  // An order given after a fall also counts the hexes of the earlier ones.
  const hexesMoved = move.declared.afterFall
    ? walked +
      (move.declared.hexesMoved ?? 0) -
      hexesMovedSinceGearChange(
        move.declared.path ?? [],
        move.declared.backwardHexes,
      )
    : walked;
  const mpSpent = mpSpentBy(
    move.declared,
    move.steps,
    step.index,
    move.grid,
    move.pricing,
  );
  const roadBonus = roadBonusAlong(
    path,
    move.declared.movementType,
    move.grid,
    move.pricing,
  );
  const counted = countedWhenStopped(
    move.declared,
    { mpSpent, hexesMoved, roadBonus },
    move.pricing,
  );
  const roadBonusLost = losesRoadBonus(
    path,
    move.declared,
    move.steps[0]?.kind === 'turn',
    move.grid,
    move.pricing,
  );
  return {
    path,
    hexesMoved,
    mpSpent,
    facing,
    counted: { ...counted, ...(roadBonusLost && { roadBonusLost }) },
  };
}

/** The failure half of a roll made on the way, for `resolvePSRNow`. */
export interface IStopWhereMet {
  readonly beforeFailure: (session: IGameSession) => IGameSession;
  readonly fallOverride: () => ILandingPlan['fall'];
  /** What follows the roll: the checks of the units that gave way. */
  readonly settled: (session: IGameSession) => IGameSession;
  /** How the move ended; undefined while no roll has failed. */
  readonly ended: () => IMovementInterruptedPayload | undefined;
}

/** End the move at `step`: the unit falls or bogs down in `at`. */
export function stopWhereMet(
  move: IMidMove,
  step: TerrainBearingMovementStep,
  stop: {
    readonly cause: 'fall' | 'bog-down';
    /** The other hex of the step, or `at` itself. */
    readonly from: IHexCoordinate;
    readonly at: IHexCoordinate;
    readonly height: number;
  },
): IStopWhereMet {
  const { declared, grid, d6Roller } = move;
  const { unitId } = declared;
  let ended: IMovementInterruptedPayload | undefined;
  let landing: ILandingPlan | undefined;
  return {
    beforeFailure: (failed) => {
      const { path, hexesMoved, mpSpent, facing, counted } = walkedTo(
        move,
        step,
      );
      landing = planLanding(failed, {
        unitId,
        from: stop.from,
        at: stop.at,
        height: stop.height,
        grid,
        d6Roller,
      });
      const { at, displaced, fallOnUnit } = landing;
      ended = {
        unitId,
        cause: stop.cause,
        at,
        facing,
        hexesMoved,
        mpSpent,
        ...counted,
        path,
        ...(displaced.length > 0 ? { displaced } : {}),
        ...(fallOnUnit ? { fallOnUnit } : {}),
      };
      // A bog-down in the declared last hex and facing cuts nothing off.
      const complete =
        stop.cause === 'bog-down' &&
        facing === declared.facing &&
        coordToKey(at) === coordToKey(declared.to);
      const stopped = complete
        ? failed
        : appendEvent(
            failed,
            createMovementInterruptedEvent({
              gameId: failed.id,
              sequence: failed.events.length,
              turn: failed.currentState.turn,
              payload: ended,
            }),
          );
      const lost = appendLandingLosses(stopped, landing);
      return fallOnUnit?.hit
        ? fallOnUnitEvents(lost, fallOnUnit, { d6Roller, grid }).reduce(
            appendEvent,
            lost,
          )
        : lost;
    },
    fallOverride: () => landing?.fall,
    settled: (rolled) =>
      landing
        ? appendDisplacedAftermath(rolled, {
            moverId: unitId,
            displaced: landing.displaced,
            aside: landing.aside,
            grid,
            d6Roller,
          })
        : rolled,
    ended: () => ended,
  };
}
