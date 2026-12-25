import type {
  IGameEvent,
  IGameSession,
  IHexGrid,
  Facing,
  IMovementCapability,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { gravityRoll } from './extremeGravityEvents';
import { createUnitStuckEvent } from './gameEvents';
import { createRuntimeMovementStateChangedEvent } from './gameEvents/movement';
import { appendEvent } from './gameSessionEvents';
import {
  movementCheckEvent,
  walkMovementChecks,
} from './gameSessionMidMoveChecks';
import { minesMetOnTheWay } from './minefields/mineState';
import { appendMovementMines } from './minefields/sessionMines';
import {
  declaredMovementHeatForUnit,
  movementHeatWaits,
} from './movement/declaredHeat';
import {
  planDeclaredExtremeGravity,
  planInteractiveMovement,
  planInteractiveMovementChecks,
  type IInteractiveMovementTerrainInput,
  type IPlannedMovementCheck,
} from './movement/interactiveMovementCheckPlan';
import {
  projectMovementCheckForecast,
  type IMovementCheckForecast,
} from './movement/movementCheckForecast';
import { isDrivingQuadVee } from './movement/quadVee';
import { type IPlannedMovementTerrainEffect } from './movement/terrainPsrTriggers';
import { applyChangedSessionTerrain } from './sessionTerrain';

export type { IInteractiveMovementTerrainInput } from './movement/interactiveMovementCheckPlan';
export type { IMovementCheckForecast } from './movement/movementCheckForecast';

/**
 * A QuadVee that falls while it changes to its tracks or wheels stays on its
 * legs (MovePathHandler.java:1814-1818).
 */
function cancelConversion(session: IGameSession, unitId: string): IGameSession {
  const unit = entryAt(session.currentState.units, unitId);
  if (!unit.prone || !unit.convertedThisTurn || !isDrivingQuadVee(unit))
    return session;
  return appendEvent(
    session,
    createRuntimeMovementStateChangedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      unitId,
      { source: 'rules_correction', conversionMode: 'mek', unitHeight: null },
    ),
  );
}

/**
 * The unit with the heat its order was priced at. An older battle has that of
 * this turn's moves in the unit's heat already (`movementHeatWaits`).
 */
function beforeItsHeat(
  session: IGameSession,
  unit: IUnitGameState,
): IUnitGameState {
  const { turn } = session.currentState;
  if (movementHeatWaits(session.currentState)) return unit;
  const built =
    declaredMovementHeatForUnit(
      session.events.filter((event) => event.turn === turn),
      unit.id,
    ) ?? 0;
  return { ...unit, heat: Math.max(0, unit.heat - built) };
}

/**
 * The gravity check is rolled at once, with its own trigger event, and a
 * vehicle's skid or sideslip is never a queued piloting roll.
 */
function isQueuedCheck({ effect, control }: IPlannedMovementCheck): boolean {
  return (
    !control &&
    effect.kind !== 'wall' &&
    effect.kind !== 'roof' &&
    effect.kind !== 'ice' &&
    (effect.kind !== 'psr' ||
      effect.psr.reasonCode !== PSRTrigger.ExtremeGravity)
  );
}

/**
 * Build the movement PSR events for one interactive movement from the shared
 * planner (`planInteractiveMovementChecks`), numbered from `startSequence`.
 * The `MovementDeclared` payload itself is not changed.
 */
export function buildInteractiveMovementTerrainEvents(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
  startSequence: number,
): readonly IGameEvent[] {
  const { declared } = input;
  // The gravity check is rolled at once, with its own trigger event.
  const planned = planInteractiveMovementChecks(
    session,
    input,
    startSequence,
  ).filter(isQueuedCheck);
  return checkEvents(session, declared.unitId, planned, startSequence);
}

/** The events of checks that are not rolled on the way. */
function checkEvents(
  session: IGameSession,
  unitId: string,
  planned: readonly IPlannedMovementTerrainEffect[],
  startSequence: number,
): readonly IGameEvent[] {
  return planned.map(({ effect }, offset) => {
    const sequence = startSequence + offset;
    if (
      effect.kind === 'wall' ||
      effect.kind === 'roof' ||
      effect.kind === 'ice'
    )
      throw new Error('Walls, roofs and ice give way as the unit moves');
    return effect.kind === 'stuck'
      ? createUnitStuckEvent(
          session.id,
          sequence,
          session.currentState.turn,
          GamePhase.Movement,
          unitId,
          effect.reason,
          effect.reasonCode,
        )
      : movementCheckEvent(session, sequence, unitId, effect.psr);
  });
}

/**
 * Forecast the movement checks the declared route would raise, before the
 * movement is locked: the same planner and order as
 * `buildInteractiveMovementTerrainEvents`, each placed on its step's hex with
 * the target number it would be rolled against when known. It assumes every
 * check passes, so checks past a likely fall are listed too.
 * `input.declared` is the would-be declaration and `input.mover` the unit as
 * it will stand after moving. Rolls nothing, creates no events and writes
 * nothing.
 */
export function forecastMovementChecks(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
): readonly IMovementCheckForecast[] {
  const planned = planInteractiveMovementChecks(
    session,
    input,
    session.events.length,
  );
  const unit = session.units.find(
    (entry) => entry.id === input.declared.unitId,
  );
  return projectMovementCheckForecast(planned, {
    state: input.mover,
    unit,
    grid: input.grid,
    optionalRules: session.config.optionalRules,
  });
}

/**
 * Play out the movement the session just declared: roll the checks it meets on
 * the way with the mines and its extreme gravity check (`walkMovementChecks`),
 * and queue the ones rolled after it. A jump, and a move in a battle recorded
 * before, sets off its mines last, on the hexes really entered. A check that
 * ends the move leaves the rest undone. The last event must be that unit's
 * `MovementDeclared`; call this once, right after `declareMovement` and before
 * the movement is locked.
 */
export function appendInteractiveMovementTerrainEffects(
  session: IGameSession,
  options: {
    readonly grid: IHexGrid;
    readonly unitId: string;
    readonly fromFacing: Facing;
    readonly capability?: IMovementCapability;
    /** The battle's dice. */
    readonly d6Roller: D6Roller;
    /** Dice of the piloting checks rolled on the way; `d6Roller` otherwise. */
    readonly checkRoller?: D6Roller;
  },
): IGameSession {
  const { grid, unitId, fromFacing, d6Roller } = options;
  const last = session.events[session.events.length - 1];
  const declared = last?.payload as IMovementDeclaredPayload | undefined;
  if (
    last?.type !== GameEventType.MovementDeclared ||
    declared?.unitId !== unitId
  ) {
    throw new Error(
      `Terrain effects need ${unitId}'s MovementDeclared as the last event`,
    );
  }

  const input = {
    grid,
    declared,
    fromFacing,
    mover: entryAt(session.currentState.units, unitId),
    capability: options.capability,
  };
  const plan = planInteractiveMovement(session, input, session.events.length);
  const walked = walkMovementChecks(
    session,
    {
      declared,
      fromFacing,
      steps: plan.steps,
      grid,
      d6Roller,
      pricing: {
        unit: beforeItsHeat(session, input.mover),
        capability: options.capability,
        environmentalConditions: session.config.environmentalConditions,
        optionalRules: session.config.optionalRules,
      },
      checkRoller: options.checkRoller,
      gravity: gravityRoll(
        unitId,
        planDeclaredExtremeGravity(session, input),
        d6Roller,
        grid,
      ),
    },
    plan.terrainChecks,
  );
  const { ended } = walked;
  let moved = cancelConversion(walked.session, unitId);
  // A unit that fell rolls nothing more; one that only stopped still does.
  const unit = entryAt(moved.currentState.units, unitId);
  if (!unit.destroyed && !(ended && unit.prone)) {
    moved = checkEvents(
      moved,
      unitId,
      [...plan.endChecks, ...walked.queued].filter(isQueuedCheck),
      moved.events.length,
    ).reduce((next, event) => appendEvent(next, event), moved);
  }
  // Walls, roofs and ice that gave way are gone for whoever moves next.
  applyChangedSessionTerrain(grid, session, moved);
  if (minesMetOnTheWay(session.currentState, declared)) return moved;
  return appendMovementMines(moved, {
    grid,
    declared: ended
      ? {
          ...declared,
          to: ended.path[ended.path.length - 1] ?? declared.from,
          path: ended.path,
        }
      : declared,
    d6Roller,
  });
}
