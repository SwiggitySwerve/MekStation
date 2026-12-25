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
import type {
  IPlannedMovementCheck,
  IVehicleControlCheck,
} from './movement/vehicleControlChecks';
import type { IMovePricing } from './movement/walkedMp';

import { createPSRTriggeredEvent } from './gameEvents';
import { stayingBack } from './gameSessionBackingCheck';
import { breakThroughWall } from './gameSessionBuildingEntry';
import { appendEvent } from './gameSessionEvents';
import { slidingAfter } from './gameSessionMekSkid';
import {
  type IMovesMines,
  lastMinedStep,
  minesMetOnTheWay,
  minesOnTheWay,
} from './gameSessionMoveMines';
import { stopWhereMet, walkedTo } from './gameSessionMoveStop';
import { resolvePSRNow } from './gameSessionPSRResolution';
import { landOnWeakRoof } from './gameSessionRoofLanding';
import { resolveVehicleControl } from './gameSessionVehicleSlide';
import { coordToKey } from './hexMath';
import { countedWhenSkidding } from './movement/kindReached';
import { hexOfStep } from './movement/movementCheckForecast';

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

/** How far a vehicle came, and what its move counts as if it slides now. */
function walkedUntilSlide(
  move: IMidMove,
  { kind, step }: IVehicleControlCheck,
): ReturnType<typeof walkedTo> {
  const walked = walkedTo(move, step);
  return kind === 'skid'
    ? {
        ...walked,
        counted: countedWhenSkidding(
          move.declared,
          walked.hexesMoved,
          move.pricing,
        ),
      }
    : walked;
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
 * entered one when level (TWGameManager.java:9554-9570). A bog-down leaves it in
 * the entered hex.
 */
function fallHex(
  grid: IHexGrid,
  step: TerrainBearingMovementStep,
  psr: IPendingPSR,
): IHexCoordinate | undefined {
  if (step.kind === 'turn') return step.at;
  if (psr.reasonCode === PSRTrigger.SwampBogDown) return step.to;
  const from = step.from && grid.hexes.get(coordToKey(step.from));
  const to = step.to && grid.hexes.get(coordToKey(step.to));
  return from && to && from.elevation < to.elevation ? step.from : step.to;
}

/** Roll now; a failure stops the move and the unit falls or bogs down. */
const rollWhereMet: MidMoveCheckHandler = (session, { psr, step, move }) => {
  const { declared, grid, d6Roller } = move;
  const { unitId } = declared;
  const at = fallHex(grid, step, psr) ?? declared.to;
  const bogged = psr.reasonCode === PSRTrigger.SwampBogDown;
  const stop = stopWhereMet(move, step, {
    cause: bogged ? 'bog-down' : 'fall',
    from:
      step.from && coordToKey(step.from) !== coordToKey(at)
        ? step.from
        : (step.to ?? at),
    at,
    height: bogged ? 0 : (psr.fallDrop?.height ?? 0),
  });
  const rolled = resolvePSRNow(
    appendEvent(
      session,
      movementCheckEvent(session, session.events.length, unitId, psr),
    ),
    {
      unitId,
      d6Roller: move.checkRoller ?? d6Roller,
      grid,
      hex: hexOfStep(step),
      beforeFailure: stop.beforeFailure,
      fallOverride: stop.fallOverride,
    },
  );
  return { session: stop.settled(rolled), ended: stop.ended() };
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
  [PSRTrigger.EnteringBuilding]: enterBuilding,
  [PSRTrigger.Skidding]: slidingAfter(rollWhereMet),
};

interface IWalkedChecks extends IMidMoveCheckResult {
  readonly queued: readonly IPlannedMovementTerrainEffect[];
}

/**
 * Walk the terrain checks and the mines in step order. Returns the checks still
 * to be queued and, when one ended the move, how it ended.
 */
export function walkMovementChecks(
  session: IGameSession,
  move: IMidMove,
  terrainChecks: readonly IPlannedMovementCheck[],
): IWalkedChecks {
  if (!minesMetOnTheWay(session.currentState, move.declared))
    return walkChecks(session, move, terrainChecks);
  const mines = minesOnTheWay(move);
  const walked = walkChecks(session, move, terrainChecks, mines);
  return { ...mines.finish(walked), queued: walked.queued };
}

function walkChecks(
  session: IGameSession,
  move: IMidMove,
  terrainChecks: readonly IPlannedMovementCheck[],
  mines?: IMovesMines,
): IWalkedChecks {
  const jumped = move.declared.movementType === MovementType.Jump;
  const queued: IPlannedMovementTerrainEffect[] = [];
  let current = session;
  for (const planned of terrainChecks) {
    const { effect, step, control } = planned;
    if (mines) {
      const blast = mines.enterUpTo(current, lastMinedStep(planned));
      current = blast.session;
      const mover = current.currentState.units[move.declared.unitId];
      if (blast.ended || mover?.destroyed)
        return { session: current, ended: blast.ended, queued };
    }
    if (control && !jumped) {
      const slid = resolveVehicleControl(current, {
        control,
        move,
        walked: walkedUntilSlide(move, control),
      });
      current = slid.session;
      if (slid.ended) return { session: current, ended: slid.ended, queued };
      continue;
    }
    if (effect.kind === 'roof') {
      const landed = landOnWeakRoof(current, { step, move });
      current = landed.session;
      if (landed.ended)
        return { session: current, ended: landed.ended, queued };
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
