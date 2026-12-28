/**
 * The mines a ground move meets on its way, hex by hex (MegaMek 48fcb2f64
 * MovePathHandler.java:4053-4110). A blast makes the 'Mechs it struck roll at
 * once; a mover that falls stops in the mined hex, and one still up walks on.
 * With the advanced probe rule each hex entered is also searched from (:4025).
 */
import {
  GamePhase,
  PSRTrigger,
  type IGameSession,
  type IMovementInterruptedPayload,
  type IPendingPSR,
} from '@/types/gameplay';

import type { IMidMove, IMidMoveCheckResult } from './gameSessionMidMoveChecks';
import type { TerrainBearingMovementStep } from './movement/terrainPsrTriggers';
import type { IPlannedMovementCheck } from './movement/vehicleControlChecks';

import { resolveDropOnSwarmers } from './battlearmor/swarmAfterMove';
import { appendMovementInterrupted } from './gameSessionMoveRoll';
import { stopWhereMet, walkedTo } from './gameSessionMoveStop';
import { resolvePSRNow } from './gameSessionPSRResolution';
import { leavesMpToUse } from './gameState/movementInterrupted';
import {
  enterMinedSteps,
  meetsMines,
  noMinesMet,
} from './minefields/mineEntry';
import { searchFromHexEntered } from './minefields/probeSearch';
import { appendMineEffects, groundEntries } from './minefields/sessionMines';
import { mayMoveOnAfterFall } from './movement/movingOnAfterFall';

/** Rolled before the mines of the same step (:3621, :3806, :3904). */
const BEFORE_MINES: ReadonlySet<PSRTrigger | undefined> = new Set([
  PSRTrigger.Skidding,
  PSRTrigger.MovingOnIce,
  PSRTrigger.EnteringRubble,
  PSRTrigger.SwampBogDown,
]);

/** The last step whose mines go off before `check` is rolled. */
export function lastMinedStep({
  control,
  effect,
  step,
}: IPlannedMovementCheck): number {
  const first =
    control !== undefined ||
    (effect.kind === 'psr' && BEFORE_MINES.has(effect.psr.reasonCode));
  return first ? step.index - 1 : step.index;
}

/** All it owes but the roll for 20 damage, which ends the phase (:17837). */
const dueNow = (pending: readonly IPendingPSR[]): readonly IPendingPSR[] =>
  pending.filter((psr) => psr.reasonCode !== PSRTrigger.PhaseDamage20Plus);

export interface IMovesMines {
  /** Enter the hexes up to the step `index`. */
  readonly enterUpTo: (
    session: IGameSession,
    index: number,
  ) => IMidMoveCheckResult;
  /** What the rest of the route sets off, once every check is made. */
  readonly finish: (walked: IMidMoveCheckResult) => IMidMoveCheckResult;
}

/** Walk the mines of `move`, which has just been declared. */
export function minesOnTheWay(move: IMidMove): IMovesMines {
  const { declared, steps, grid, d6Roller, pricing } = move;
  const { unitId } = declared;
  const entries = steps.filter(
    (step) => step.kind === 'forward' || step.kind === 'lateral',
  );
  const last = steps.at(-1);
  // The drop or hull down that ends a move is one more step, which the walk
  // up to the last hex does not list.
  const posturesAfter =
    declared.goProneAttempt === true || declared.hullDownEntryAttempt === true;
  const met = noMinesMet();
  let entered = 0;
  /** A blast with steps still to take, or a field found on any step. */
  let blasted = false;
  let found = false;

  const enter = (
    session: IGameSession,
    step: TerrainBearingMovementStep,
  ): IMidMoveCheckResult & { readonly wentOff: boolean } => {
    const at = step.to;
    if (!at || !meetsMines(session.currentState, grid, [step]))
      return { session, wentOff: false };
    const stop = stopWhereMet(move, step, {
      cause: 'fall',
      from: at,
      at,
      height: 0,
    });
    let wentOff = false;
    const gravity = (log: IGameSession): IGameSession =>
      (step === last && move.gravity?.(log)) || log;
    const after = appendMineEffects(
      session,
      {
        grid,
        d6Roller,
        rollNow: (log, struck) =>
          resolvePSRNow(struck === unitId ? gravity(log) : log, {
            unitId: struck,
            d6Roller: move.checkRoller ?? d6Roller,
            grid,
            due: dueNow,
            ...(struck === unitId ? { ...stop, hex: at } : {}),
          }),
      },
      GamePhase.Movement,
      (host) => {
        wentOff = enterMinedSteps(host, unitId, [step], met);
      },
    );
    const settled = stop.settled(wentOff ? gravity(after) : after);
    const fallen = stop.ended();
    const destroyed = settled.currentState.units[unitId]?.destroyed === true;
    // A wreck with no fall of its own still lies where the blast struck it.
    if (fallen || step === last || !wentOff || !destroyed)
      return { session: settled, ended: fallen, wentOff };
    const { counted, ...soFar } = walkedTo(move, step);
    const ended = {
      unitId,
      cause: 'destroyed' as const,
      at,
      ...soFar,
      ...counted,
    };
    return {
      session: appendMovementInterrupted(settled, ended),
      ended,
      wentOff,
    };
  };

  const enterUpTo: IMovesMines['enterUpTo'] = (session, index) => {
    let current = session;
    for (
      let step = entries[entered];
      step && step.index <= index;
      step = entries[entered]
    ) {
      entered += 1;
      const searched = searchFromHexEntered(current, unitId, step.to, d6Roller);
      if (searched !== current) found = true;
      const met = enter(searched, step);
      current = met.session;
      if (met.wentOff && (step !== last || posturesAfter)) blasted = true;
      if (met.ended || current.currentState.units[unitId]?.destroyed)
        return { session: current, ended: met.ended };
    }
    return { session: current };
  };

  /** Where a move that stopped or slid came through after its last step. */
  const enterRest = (
    session: IGameSession,
    ended: NonNullable<IMidMoveCheckResult['ended']>,
  ): IMidMoveCheckResult => {
    let current = session;
    const index = entries[entered]?.index ?? last?.index ?? 0;
    for (const entry of groundEntries(ended.path).slice(entered)) {
      const met = enter(current, { ...entry, index });
      current = met.session;
      if (met.ended) return { session: current, ended: met.ended };
    }
    return { session: current, ended };
  };

  /** The unit may use the MP it has left (:1874-1882). */
  const actAgain = (
    session: IGameSession,
    cause: 'mine' | 'probe',
    ended: IMovementInterruptedPayload | undefined,
  ): IGameSession => {
    if (!last) return session;
    const walked = walkedTo(move, last);
    const { roadBonusLost } = ended ?? walked.counted;
    const stopped = ended ?? {
      ...walked,
      at: declared.to,
      facing: declared.facing,
      mpSpent: declared.mpUsed,
    };
    const told = appendMovementInterrupted(session, {
      unitId,
      cause,
      at: stopped.at,
      facing: stopped.facing,
      hexesMoved: stopped.hexesMoved,
      mpSpent: stopped.mpSpent,
      ...(roadBonusLost && { roadBonusLost }),
      path: stopped.path,
    });
    return mayMoveOnAfterFall(
      told.currentState.units[unitId],
      pricing.capability,
      pricing.optionalRules,
    )
      ? resolveDropOnSwarmers(told, unitId, {
          d6Roller: move.checkRoller ?? d6Roller,
          grid,
        })
      : session;
  };

  return {
    enterUpTo,
    finish: (walked) => {
      if (walked.session.currentState.units[unitId]?.destroyed) return walked;
      const through = walked.ended
        ? enterRest(walked.session, walked.ended)
        : enterUpTo(walked.session, Infinity);
      const { ended, session } = through;
      if (ended && leavesMpToUse(ended.cause)) return through;
      // A slide ends the turn in spite of a blast, but not of a find (:1888).
      const byMine = blasted && (!ended || ended.cause === 'backing');
      if (!byMine && !found) return through;
      return {
        ...through,
        session: actAgain(session, byMine ? 'mine' : 'probe', ended),
      };
    },
  };
}
