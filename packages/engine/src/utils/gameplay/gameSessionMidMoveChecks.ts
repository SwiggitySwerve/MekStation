/**
 * The checks a declared move meets on its way, rolled where the unit meets
 * them (MegaMek 48fcb2f64 MovePathHandler.java `doSkillCheckWhileMoving`). A
 * check that ends the move records `MovementInterrupted` and drops every
 * later check. A jump's checks are all rolled after it lands.
 */
import {
  GamePhase,
  MovementType,
  PSRTrigger,
  type Facing,
  type IGameEvent,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IMovementStep,
  type IPendingPSR,
} from '@/types/gameplay';
import { projectPsrTriggerTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import type { D6Roller } from './diceTypes';
import type {
  IPlannedMovementTerrainEffect,
  TerrainBearingMovementStep,
} from './movement/terrainPsrTriggers';
import type { IPlannedMovementCheck } from './movement/vehicleControlChecks';

import { fallOnUnitEvents } from './fallOnUnit';
import { createPSRTriggeredEvent } from './gameEvents';
import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { stayingBack } from './gameSessionBackingCheck';
import { breakThroughWall } from './gameSessionBuildingEntry';
import { appendEvent } from './gameSessionEvents';
import { slidingAfter } from './gameSessionMekSkid';
import { resolvePSRNow } from './gameSessionPSRResolution';
import { resolveVehicleControl } from './gameSessionVehicleSlide';
import { coordToKey } from './hexMath';
import { hexesMovedSinceGearChange } from './movement/mixedMove';
import { type IMovePricing, mpSpentBy } from './movement/walkedMp';
import {
  appendDisplacedAftermath,
  appendLandingLosses,
  planLanding,
  type ILandingPlan,
} from './movementLanding';

/** The declared move being walked. */
export interface IMidMove {
  readonly declared: IMovementDeclaredPayload;
  readonly fromFacing: Facing;
  readonly steps: readonly IMovementStep[];
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
  /** What the order was priced with, to tell how much of it was spent. */
  readonly pricing: IMovePricing;
  /** Dice of the piloting check itself; `d6Roller` when left out. */
  readonly checkRoller?: D6Roller;
}

/** One check as the unit reaches the step that raises it. */
export interface IMidMoveCheck {
  readonly psr: IPendingPSR;
  readonly step: TerrainBearingMovementStep;
  readonly move: IMidMove;
}

/** The session after the roll; `ended` when the move stops here. */
export interface IMidMoveCheckResult {
  readonly session: IGameSession;
  readonly ended?: IMovementInterruptedPayload;
}

export type MidMoveCheckHandler = (
  session: IGameSession,
  check: IMidMoveCheck,
) => IMidMoveCheckResult;

/** The `PSRTriggered` event of one movement check. */
export function movementCheckEvent(
  session: IGameSession,
  sequence: number,
  unitId: string,
  psr: IPendingPSR,
): IGameEvent {
  return createPSRTriggeredEvent({
    gameId: session.id,
    sequence,
    turn: session.currentState.turn,
    phase: GamePhase.Movement,
    unitId,
    reason: psr.reason,
    additionalModifier: psr.additionalModifier,
    triggerSource: psr.triggerSource,
    basePilotingSkill: session.units.find((unit) => unit.id === unitId)
      ?.piloting,
    reasonCode: psr.reasonCode,
    fallDrop: psr.fallDrop,
    // Only the water depth is read again, by Frogman.
    terrainLevel:
      psr.reasonCode === PSRTrigger.EnteringWater
        ? psr.terrainLevel
        : undefined,
    ...projectPsrTriggerTarget(psr),
  });
}

/**
 * Where a unit that fails here ends up: the lower of the two hexes, the
 * entered one when level (TWGameManager.java:9554-9570). A bog-down and a
 * collapsing building leave it in the entered hex.
 */
function fallHex(
  grid: IHexGrid,
  step: TerrainBearingMovementStep,
  psr: IPendingPSR,
): IHexCoordinate | undefined {
  if (step.kind === 'turn') return step.at;
  if (
    psr.reasonCode === PSRTrigger.SwampBogDown ||
    psr.reasonCode === PSRTrigger.BuildingCollapse
  )
    return step.to;
  const from = step.from && grid.hexes.get(coordToKey(step.from));
  const to = step.to && grid.hexes.get(coordToKey(step.to));
  return from && to && from.elevation < to.elevation ? step.from : step.to;
}

/**
 * The hexes entered, those that count as moved, the MP spent and the facing
 * held when the unit reaches `step`.
 */
export function walkedTo(
  move: IMidMove,
  step: TerrainBearingMovementStep,
): {
  readonly path: readonly IHexCoordinate[];
  readonly hexesMoved: number;
  readonly mpSpent: number;
  readonly facing: Facing;
} {
  const path: IHexCoordinate[] = [move.declared.from];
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
  return { path, hexesMoved, mpSpent, facing };
}

/** Roll now; a failure stops the move and the unit falls or bogs down. */
const rollWhereMet: MidMoveCheckHandler = (session, { psr, step, move }) => {
  const { declared, grid, d6Roller } = move;
  const { unitId } = declared;
  let ended: IMovementInterruptedPayload | undefined;
  let landing: ILandingPlan | undefined;
  let rolled = resolvePSRNow(
    appendEvent(
      session,
      movementCheckEvent(session, session.events.length, unitId, psr),
    ),
    {
      unitId,
      d6Roller: move.checkRoller ?? d6Roller,
      grid,
      beforeFailure: (failed) => {
        const { path, hexesMoved, mpSpent, facing } = walkedTo(move, step);
        const lands = fallHex(grid, step, psr) ?? declared.to;
        const bogged = psr.reasonCode === PSRTrigger.SwampBogDown;
        const otherHex =
          step.from && coordToKey(step.from) !== coordToKey(lands)
            ? step.from
            : (step.to ?? lands);
        landing = planLanding(failed, {
          unitId,
          from: otherHex,
          at: lands,
          height: bogged ? 0 : (psr.fallDrop?.height ?? 0),
          grid,
          d6Roller,
        });
        const { at, displaced, fallOnUnit } = landing;
        ended = {
          unitId,
          cause: bogged ? 'bog-down' : 'fall',
          at,
          facing,
          hexesMoved,
          mpSpent,
          path,
          ...(displaced.length > 0 ? { displaced } : {}),
          ...(fallOnUnit ? { fallOnUnit } : {}),
        };
        // A bog-down in the declared last hex and facing cuts nothing off.
        const complete =
          bogged &&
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
    },
  );
  if (landing) {
    rolled = appendDisplacedAftermath(rolled, {
      moverId: unitId,
      displaced: landing.displaced,
      aside: landing.aside,
      grid,
      d6Roller,
    });
  }
  return { session: rolled, ended };
};

const enterBuilding = breakThroughWall(walkedTo);

/**
 * The handler of each kind of check that is rolled on the way. A check with no
 * handler here is queued and rolled at the end of the phase.
 */
export const MID_MOVE_CHECK_HANDLERS: Partial<
  Record<PSRTrigger, MidMoveCheckHandler>
> = {
  [PSRTrigger.EnteringWater]: rollWhereMet,
  [PSRTrigger.EnteringRubble]: rollWhereMet,
  [PSRTrigger.BackwardLevelChange]: stayingBack(rollWhereMet, walkedTo),
  [PSRTrigger.MovingOnIce]: rollWhereMet,
  [PSRTrigger.SwampBogDown]: rollWhereMet,
  [PSRTrigger.BuildingCollapse]: rollWhereMet,
  [PSRTrigger.EnteringBuilding]: enterBuilding,
  [PSRTrigger.Skidding]: slidingAfter(rollWhereMet),
};

/**
 * Walk the terrain checks in step order. Returns the checks still to be queued
 * and, when one ended the move, how it ended.
 */
export function walkMovementChecks(
  session: IGameSession,
  move: IMidMove,
  terrainChecks: readonly IPlannedMovementCheck[],
): IMidMoveCheckResult & {
  readonly queued: readonly IPlannedMovementTerrainEffect[];
} {
  const jumped = move.declared.movementType === MovementType.Jump;
  const queued: IPlannedMovementTerrainEffect[] = [];
  let current = session;
  for (const planned of terrainChecks) {
    const { effect, step, control } = planned;
    if (control && !jumped) {
      const slid = resolveVehicleControl(current, {
        control,
        move,
        walked: walkedTo(move, control.step),
      });
      current = slid.session;
      if (slid.ended) return { session: current, ended: slid.ended, queued };
      continue;
    }
    if (effect.kind === 'wall') {
      const entered = enterBuilding(current, { step, move });
      current = entered.session;
      if (entered.ended)
        return { session: current, ended: entered.ended, queued };
      continue;
    }
    const handler =
      effect.kind === 'psr' && !jumped && effect.psr.reasonCode !== undefined
        ? MID_MOVE_CHECK_HANDLERS[effect.psr.reasonCode]
        : undefined;
    if (!handler || effect.kind !== 'psr') {
      queued.push(planned);
      continue;
    }
    const result = handler(current, { psr: effect.psr, step, move });
    current = result.session;
    if (result.ended) return { session: current, ended: result.ended, queued };
  }
  return { session: current, queued };
}
