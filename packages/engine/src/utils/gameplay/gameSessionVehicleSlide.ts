/**
 * A vehicle's skid or sideslip roll, made where the move meets it, and what a
 * failure does (MegaMek 48fcb2f64 MovePathHandler.java:3621-3790,
 * TWGameManager.java:4730-5520). The slide is planned by `planSlide`; this
 * turns its plan into events. It reads only the event log and its state, so
 * any kind of battle can use it.
 */
import {
  type Facing,
  GamePhase,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementInterruptedPayload,
  type IPendingPSR,
  type IPhysicalDisplacement,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';
import type { ISlideBattle } from './gameSessionSlideBattle';
import type { countedWhenSkidding } from './movement/kindReached';

import { createPSRResolvedEvent, createPSRTriggeredEvent } from './gameEvents';
import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { appendEvent } from './gameSessionEvents';
import { applyConsequence } from './gameSessionSlideConsequences';
import { appendMotiveRoll } from './gameSessionSlideDamage';
import {
  avoidTarget,
  chargeTarget,
  obstaclesFor,
} from './gameSessionSlideUnits';
import { pilotMovementFacts } from './movement/costContext';
import { forecastPsrTargetNumber } from './movement/movementCheckForecast';
import {
  gridForForcedMovement,
  unitsAfterDisplacements,
  unitsThatMustLeave,
} from './movement/occupancy';
import {
  type ISlideInput,
  type ISlidePlan,
  planSlide,
} from './movement/skidSlide';
import {
  drivenVehicle,
  type IVehicleControlCheck,
} from './movement/vehicleControlChecks';
import { hasPilotingAptitude, rollSkillDice } from './naturalAptitude';
import {
  computeDisplacementWithDominoChain,
  computeValidDisplacement,
} from './physicalAttacks/displacement';
import { projectPsrTriggerTarget } from './pilotingSkillRolls/eventTargets';
import { unitMass } from './unitFall';

/** One roll as the unit reaches it. */
export interface IVehicleControlRoll {
  readonly control: IVehicleControlCheck;
  readonly move: {
    readonly declared: { readonly unitId: string };
    readonly grid: IHexGrid;
    readonly d6Roller: D6Roller;
  };
  /** The hexes entered and the facing held when the unit rolls. */
  readonly walked: {
    readonly path: readonly IHexCoordinate[];
    readonly hexesMoved: number;
    readonly mpSpent?: number;
    readonly facing: Facing;
    /** What the move counts as when it ends in this slide. */
    readonly counted?: ReturnType<typeof countedWhenSkidding>;
  };
}

/**
 * Roll the check. A pass changes nothing else; a failed skid damages the
 * motive system, slides and ends the move; a failed sideslip ends it only
 * when it slips at least one hex.
 */
export function resolveVehicleControl(
  session: IGameSession,
  { control, move, walked }: IVehicleControlRoll,
): {
  readonly session: IGameSession;
  readonly ended?: IMovementInterruptedPayload;
} {
  const { grid, d6Roller } = move;
  const { unitId } = move.declared;
  const battle: ISlideBattle = { unitId, grid, d6Roller };
  const unit = session.currentState.units[unitId];
  if (!unit || unit.destroyed || !drivenVehicle(unit)) return { session };

  const rolled = appendRoll(session, unitId, control.psr, d6Roller);
  if (rolled.passed) return { session: rolled.session };
  const distance = slideDistance(control, rolled.margin);
  if (control.kind === 'sideslip' && distance === 0) {
    return { session: rolled.session };
  }

  const damaged =
    control.kind === 'skid'
      ? appendMotiveRoll(rolled.session, battle)
      : rolled.session;
  const vehicle = drivenVehicle(damaged.currentState.units[unitId]!)!;
  const flies = vehicle.mode === 'vtol' || vehicle.mode === 'wige';
  return slideUnit(damaged, battle, {
    cause: control.kind,
    start: control.controlled ? control.next : control.at,
    direction: control.direction,
    distance,
    hexesBefore: control.hexesBefore,
    walked,
    mode: vehicle.mode,
    isMek: false,
    altitude: flies ? (vehicle.state.altitude ?? 0) : 0,
    amphibious: control.amphibious,
  });
}

/**
 * Half the hexes moved for a skid; the margin of failure, at most one less
 * than the hexes moved, for a sideslip, and one hex for a controlled one
 * (MovePathHandler.java:3658, 3741-3758).
 */
function slideDistance(control: IVehicleControlCheck, margin: number): number {
  if (control.kind === 'skid') return Math.round(control.hexesBefore / 2);
  if (control.controlled) return 1;
  return Math.max(0, Math.min(margin, control.hexesBefore - 1));
}

/** The trigger and the result of one roll, neither of which drops a unit. */
export function appendRoll(
  session: IGameSession,
  unitId: string,
  psr: IPendingPSR,
  d6Roller: D6Roller,
): {
  readonly session: IGameSession;
  readonly passed: boolean;
  readonly margin: number;
} {
  const state = session.currentState.units[unitId]!;
  const unit = session.units?.find((entry) => entry.id === unitId);
  const piloting = unit?.piloting ?? state.piloting;
  const targetNumber = forecastPsrTargetNumber(psr, {
    state,
    unit,
    optionalRules: session.config.optionalRules,
  });
  const { turn } = session.currentState;
  const phase = GamePhase.Movement;
  const triggered = appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: piloting,
      ...projectPsrTriggerTarget(psr),
    }),
  );
  const roll =
    targetNumber === undefined
      ? 0
      : rollSkillDice(d6Roller, hasPilotingAptitude(state.abilities)).total;
  const passed = targetNumber !== undefined && roll >= targetNumber;
  const common = {
    gameId: session.id,
    sequence: triggered.events.length,
    turn,
    phase,
    unitId,
    reason: psr.reason,
    reasonCode: psr.reasonCode,
    roll,
  };
  const resolved = appendEvent(
    triggered,
    createPSRResolvedEvent(
      targetNumber === undefined
        ? { ...common, automaticFailure: true, modifiers: 0, passed: false }
        : {
            ...common,
            targetNumber,
            modifiers: targetNumber - (piloting ?? 5),
            passed,
          },
    ),
  );
  return {
    session: resolved,
    passed,
    margin:
      targetNumber === undefined
        ? Number.MAX_SAFE_INTEGER
        : targetNumber - roll,
  };
}

/** Where a unit slides from, which way and how far. */
export interface IUnitSlide {
  readonly cause: 'skid' | 'sideslip';
  readonly start: IHexCoordinate;
  readonly direction: Facing;
  readonly distance: number;
  /** Hexes moved before the slide. */
  readonly hexesBefore: number;
  readonly walked: IVehicleControlRoll['walked'];
  readonly mode: ISlideInput['mode'];
  readonly isMek: boolean;
  readonly altitude: number;
  readonly amphibious?: boolean;
}

/** Move the unit along the slide, then deal out what the slide ran into. */
export function slideUnit(
  session: IGameSession,
  battle: ISlideBattle,
  input: IUnitSlide,
): {
  readonly session: IGameSession;
  readonly ended: IMovementInterruptedPayload;
} {
  const { walked, distance, start } = input;
  const { unitId, grid, d6Roller } = battle;
  const unit = session.currentState.units[unitId]!;
  const forced = gridForForcedMovement(grid, session.currentState.units);
  const mustLeave = (hex: IHexCoordinate) =>
    unitsThatMustLeave(forced, unitId, hex);
  const planned = planSlide({
    grid,
    mode: input.mode,
    isMek: input.isMek,
    tonnage: unitMass(unit, session.units),
    amphibious: input.amphibious,
    driver: pilotMovementFacts(unit),
    altitude: input.altitude,
    start,
    direction: input.direction,
    distance,
    obstacles: obstaclesFor(session, unitId),
    mustLeave,
    avoidTarget: (id) => avoidTarget(session, id),
    chargeTarget: (id) => chargeTarget(session, battle, id, start),
    d6Roller,
  });
  const { plan, shoves } = withShoves(session, battle, planned, {
    start,
    mustLeave,
  });
  const path = [...walked.path, ...plan.entered];
  const ended: IMovementInterruptedPayload = {
    unitId,
    cause: input.cause,
    at: plan.end,
    facing: walked.facing,
    hexesMoved: walked.hexesMoved + plan.entered.length,
    // Slid hexes cost no MP.
    ...(walked.mpSpent !== undefined ? { mpSpent: walked.mpSpent } : {}),
    ...walked.counted,
    path,
  };
  let current = appendEvent(
    session,
    createMovementInterruptedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      payload: ended,
    }),
  );
  const charged = new Set(
    plan.consequences.flatMap((entry) =>
      entry.type === 'charge' ? [entry.unitId] : [],
    ),
  );
  for (const consequence of plan.consequences) {
    current = applyConsequence(current, battle, consequence, {
      shoves,
      direction: input.direction,
      hexesBefore: input.hexesBefore,
      // Hexes moved before the slide, slid ones and the one crashed into.
      crashHexes: input.hexesBefore + plan.entered.length + 1,
      charged,
    });
  }
  return { session: current, ended };
}

/**
 * Where each unit without room in the final hex is pushed. When one of them has
 * nowhere to go, the slide stops in the last hex with room, with none of
 * what the last hex would have done.
 */
function withShoves(
  session: IGameSession,
  { unitId, grid }: ISlideBattle,
  plan: ISlidePlan,
  options: {
    readonly start: IHexCoordinate;
    readonly mustLeave: ISlideInput['mustLeave'];
  },
): {
  readonly plan: ISlidePlan;
  readonly shoves: ReadonlyMap<string, readonly IPhysicalDisplacement[]>;
} {
  const shoves = new Map<string, readonly IPhysicalDisplacement[]>();
  let units: IGameSession['currentState']['units'] = {
    ...session.currentState.units,
    [unitId]: { ...session.currentState.units[unitId]!, position: plan.end },
  };
  for (const consequence of plan.consequences) {
    if (consequence.type !== 'displace') continue;
    const { unitId: other, hex, direction } = consequence;
    const occupied = gridForForcedMovement(grid, units);
    const to = computeValidDisplacement(occupied, other, hex, direction);
    const chain =
      to &&
      computeDisplacementWithDominoChain({
        grid: occupied,
        unitId: other,
        from: hex,
        to,
        reason: 'charge',
      });
    if (!chain) {
      const entered = plan.entered.slice(0, -1);
      for (
        let last = entered[entered.length - 1];
        last && options.mustLeave(last).length > 0;
        last = entered[entered.length - 1]
      ) {
        entered.pop();
      }
      return {
        plan: {
          entered,
          end: entered[entered.length - 1] ?? options.start,
          consequences: plan.consequences.filter(
            (entry) => entry.type === 'avoided',
          ),
        },
        shoves: new Map(),
      };
    }
    shoves.set(other, chain);
    units = unitsAfterDisplacements(units, chain);
  }
  return { plan, shoves };
}
