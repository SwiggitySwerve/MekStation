import type {
  IGameEvent,
  IGameSession,
  IHexGrid,
  Facing,
  IMovementCapability,
  IMovementDeclaredPayload,
} from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';
import { projectPsrTriggerTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';
import { entryAt } from '@/utils/indexed';

import { extremeGravityEvents } from './extremeGravityEvents';
import { createPSRTriggeredEvent, createUnitStuckEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { appendMovementMines } from './minefields/sessionMines';
import {
  planDeclaredExtremeGravity,
  planInteractiveMovementChecks,
  type IInteractiveMovementTerrainInput,
} from './movement/interactiveMovementCheckPlan';
import {
  projectMovementCheckForecast,
  type IMovementCheckForecast,
} from './movement/movementCheckForecast';

export type { IInteractiveMovementTerrainInput } from './movement/interactiveMovementCheckPlan';
export type { IMovementCheckForecast } from './movement/movementCheckForecast';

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
  ).filter(
    ({ effect }) =>
      effect.kind !== 'psr' ||
      effect.psr.reasonCode !== PSRTrigger.ExtremeGravity,
  );
  const sessionUnit = session.units.find((unit) => unit.id === declared.unitId);
  const piloting = sessionUnit?.piloting;
  const { turn } = session.currentState;

  return planned.map(({ effect }, offset) => {
    const sequence = startSequence + offset;
    if (effect.kind === 'stuck') {
      return createUnitStuckEvent(
        session.id,
        sequence,
        turn,
        GamePhase.Movement,
        declared.unitId,
        effect.reason,
        effect.reasonCode,
      );
    }
    const { psr } = effect;
    return createPSRTriggeredEvent({
      gameId: session.id,
      sequence,
      turn,
      phase: GamePhase.Movement,
      unitId: declared.unitId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: piloting,
      reasonCode: psr.reasonCode,
      fallDrop: psr.fallDrop,
      // Only the water depth is read again, by Frogman.
      terrainLevel:
        psr.reasonCode === PSRTrigger.EnteringWater
          ? psr.terrainLevel
          : undefined,
      ...projectPsrTriggerTarget(psr),
    });
  });
}

/**
 * Forecast the movement checks the declared route would queue at commit,
 * before the movement is locked: the same planner and order as
 * `buildInteractiveMovementTerrainEvents`, each placed on its step's hex with
 * the target number `resolvePendingPSRs` would roll against when known.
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
  return projectMovementCheckForecast(planned, { state: input.mover, unit });
}

/**
 * Append the terrain events for the movement the session just declared, then
 * roll its extreme gravity check and set off the mines on its way, the parts
 * that roll dice. The
 * last event must be that unit's `MovementDeclared`; call this once, right
 * after `declareMovement` and before the movement is locked.
 */
export function appendInteractiveMovementTerrainEffects(
  session: IGameSession,
  options: {
    readonly grid: IHexGrid;
    readonly unitId: string;
    readonly fromFacing: Facing;
    readonly capability?: IMovementCapability;
    /** The battle's dice; drawn for a gravity check or a mined hex. */
    readonly d6Roller: D6Roller;
  },
): IGameSession {
  const last = session.events[session.events.length - 1];
  const declared = last?.payload as IMovementDeclaredPayload | undefined;
  if (
    last?.type !== GameEventType.MovementDeclared ||
    declared?.unitId !== options.unitId
  ) {
    throw new Error(
      `Terrain effects need ${options.unitId}'s MovementDeclared as the last event`,
    );
  }

  const input = {
    grid: options.grid,
    declared,
    fromFacing: options.fromFacing,
    mover: entryAt(session.currentState.units, options.unitId),
    capability: options.capability,
  };
  const events = buildInteractiveMovementTerrainEvents(
    session,
    input,
    session.events.length,
  );
  let moved = events.reduce((next, event) => appendEvent(next, event), session);
  const gravity = planDeclaredExtremeGravity(session, input);
  if (gravity) {
    moved = extremeGravityEvents(moved, {
      unitId: options.unitId,
      check: gravity,
      d6Roller: options.d6Roller,
    }).reduce((next, event) => appendEvent(next, event), moved);
  }
  return appendMovementMines(moved, {
    grid: options.grid,
    declared,
    d6Roller: options.d6Roller,
  });
}
