/**
 * Ice over water under a unit that walks onto it or lands on it from a jump
 * (MegaMek 48fcb2f64 MovePathHandler.java:1580-1612, 4193-4225). A step breaks
 * it on a 6. A landing breaks it on 4 or more; when it holds the unit rolls to
 * keep its feet, and a fall breaks it on a 6 after all.
 */
import {
  GamePhase,
  MovementType,
  type IGameSession,
  type IPendingPSR,
} from '@/types/gameplay';

import type {
  IMidMoveCheck,
  IMidMoveCheckResult,
} from './gameSessionMidMoveChecks';

import { createTerrainChangedEvent } from './gameEvents';
import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { appendEvent } from './gameSessionEvents';
import { movementCheckEvent } from './gameSessionMidMoveChecks';
import { walkedTo } from './gameSessionMoveStop';
import { resolvePSRNow } from './gameSessionPSRResolution';
import { computeHexTargetTerrainChange } from './hexTarget';
import { dropThroughIce, sinksIn } from './iceBreak';
import { effectiveSessionGrid } from './sessionTerrain';

const STEP_BREAKS_ON = 6;
const LANDING_BREAKS_ON = 4;

type IIceStep = Omit<IMidMoveCheck, 'psr'>;

/** Roll for the ice the unit just stepped or landed on. */
export function strainIce(
  session: IGameSession,
  { step, move, landing }: IIceStep & { readonly landing?: IPendingPSR },
): IMidMoveCheckResult {
  const { d6Roller, declared } = move;
  const jumped = declared.movementType === MovementType.Jump;
  if (d6Roller() >= (jumped ? LANDING_BREAKS_ON : STEP_BREAKS_ON))
    return breakIce(session, { step, move });
  if (!landing) return { session };
  const { unitId, to: hex } = declared;
  let fell = false;
  const rolled = resolvePSRNow(
    appendEvent(
      session,
      movementCheckEvent(session, session.events.length, unitId, landing),
    ),
    {
      unitId,
      d6Roller: move.checkRoller ?? d6Roller,
      grid: move.grid,
      hex,
      beforeFailure: (failed) => {
        fell = true;
        return failed;
      },
    },
  );
  return fell && d6Roller() >= STEP_BREAKS_ON
    ? breakIce(rolled, { step, move })
    : { session: rolled };
}

/**
 * Take the ice away and drop what stands on it. A unit that falls in on its way
 * goes no further.
 */
function breakIce(
  session: IGameSession,
  { step, move }: IIceStep,
): IMidMoveCheckResult {
  const { declared, d6Roller } = move;
  const { unitId } = declared;
  const hex = step.to ?? declared.to;
  const change = computeHexTargetTerrainChange({
    grid: effectiveSessionGrid(session, move.grid) ?? move.grid,
    hex,
    kind: 'ice',
    damage: Infinity,
    attackerId: unitId,
  });
  if (!change) return { session };
  const { turn } = session.currentState;
  const open = appendEvent(
    session,
    createTerrainChangedEvent(
      session.id,
      session.events.length,
      turn,
      GamePhase.Movement,
      { ...change, reason: 'ice_broken' },
    ),
  );
  const drop = (log: IGameSession): IGameSession =>
    dropThroughIce(log, hex, { d6Roller, grid: move.grid });
  const mover = open.currentState.units[unitId];
  if (
    declared.movementType === MovementType.Jump ||
    !mover ||
    !sinksIn(mover, effectiveSessionGrid(open, move.grid), hex)
  )
    return { session: drop(open) };
  const { counted, ...walked } = walkedTo(move, step);
  const ended = {
    unitId,
    cause: 'fall' as const,
    at: hex,
    ...walked,
    ...counted,
  };
  const stopped = appendEvent(
    open,
    createMovementInterruptedEvent({
      gameId: open.id,
      sequence: open.events.length,
      turn,
      payload: ended,
    }),
  );
  return { session: drop(stopped), ended };
}
