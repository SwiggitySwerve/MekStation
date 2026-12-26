import type {
  IComponentDamageState,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IPendingPSR,
  IPSRResolvedPayload,
  IPSRResolutionTarget,
  IUnitGameState,
} from '@/types/gameplay';

import { GamePhase, PSRTrigger } from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import { buildDefaultComponentDamageState } from './componentDamage';
import { type D6Roller, type DiceRoller } from './diceTypes';
import { createPSRResolvedEvent, createUnitStuckEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { isGyroDestroyedForType } from './gyroRules';
import { queueLostLegPSRs } from './lostLegFall';
import { duringItsMove } from './movement/quadVee';
import { failedBogDownGrantsJumpUnstick } from './movement/stuckState';
import { canFall } from './movement/terrainPsrTriggers';
import {
  type IPSRBatchResult,
  type IPSRResult,
  resolveAllPSRs,
} from './pilotingSkillRolls';
import { projectPsrResolutionTarget } from './pilotingSkillRolls/eventTargets';
import { type IRollGround } from './pilotingSkillRolls/ground';
import { buildPsrUnitModifierInputs } from './pilotingSkillRolls/unitModifierInputs';
import { effectiveSessionGrid } from './sessionTerrain';
import { appendUnitFall, type IUnitFall } from './unitFall';

/**
 * A fall caused by a destroyed gyro still lets the pilot roll to avoid a
 * wound, at +6 (MegaMek 48fcb2f64 TWRulesPilot.java:66-69).
 */
const DESTROYED_GYRO_FALL_MODIFIER = 6;

interface IPsrUnitResolutionContext {
  readonly turn: number;
  readonly phase: IGameSession['currentState']['phase'];
  readonly unitId: string;
  readonly unitState: IUnitGameState;
  readonly unit: IGameUnit;
  readonly pendingPSRs: readonly IPendingPSR[];
  readonly componentDamage: IComponentDamageState;
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
  readonly ground: NonNullable<IRollGround>;
  /** Runs after a failed roll is recorded, before the fall or the bog-down. */
  readonly beforeFailure?: (session: IGameSession) => IGameSession;
  /** Read after `beforeFailure`: how this fall differs from the queued check. */
  readonly fallOverride?: () => IFallOverride | undefined;
}

type IFallOverride = Partial<Pick<IUnitFall, 'drop' | 'fallRoll'>>;

type IPsrEventResolutionDetails = Omit<
  IPSRResolvedPayload,
  'unitId' | 'targetNumber' | 'automaticFailure'
> &
  IPSRResolutionTarget;

interface IPsrFallReason {
  readonly reason?: string;
  readonly reasonCode?: IPendingPSR['reasonCode'];
}

/**
 * Roll every check the units still owe. `grid` is the live board; without it
 * the roll and the fall read the board the battle recorded.
 */
export function resolvePendingPSRs(
  session: IGameSession,
  diceRoller: DiceRoller,
  grid?: IHexGrid,
): IGameSession {
  return resolveOwedPSRs(session, diceRoller, grid, () => true);
}

/**
 * Fell every standing 'Mech that lost a leg, at the end of the phase it lost it
 * in. Its other checks go with the fall; those of other units stay queued.
 */
export function fallFromLostLegs(
  session: IGameSession,
  diceRoller: DiceRoller,
  grid?: IHexGrid,
): IGameSession {
  return resolveOwedPSRs(session, diceRoller, grid, (pending) =>
    pending.some(({ reasonCode }) => reasonCode === PSRTrigger.LegDestroyed),
  );
}

/** Roll the checks of each unit whose queue is `due`, lost legs included. */
function resolveOwedPSRs(
  session: IGameSession,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
  due: (pending: readonly IPendingPSR[]) => boolean,
): IGameSession {
  let currentSession = queueLostLegPSRs(session);
  const { turn, phase } = currentSession.currentState;
  const unitIds = Object.keys(currentSession.currentState.units);

  for (const unitId of unitIds) {
    if (!due(currentSession.currentState.units[unitId]?.pendingPSRs ?? []))
      continue;
    const context = createPsrUnitResolutionContext(
      currentSession,
      unitId,
      createD6Roller(diceRoller),
      turn,
      phase,
      grid,
    );
    if (!context) continue;

    currentSession = resolvePendingPsrForUnit(currentSession, context);
  }

  return currentSession;
}

/**
 * Roll the unit's last queued check at once, or those `due`, with the same
 * modifiers and events as `resolvePendingPSRs`. On a failure `beforeFailure` runs after the
 * roll and before what the failure does. The ground is that of `hex`, or of the
 * hex the unit is in. A unit that cannot fall rolls nothing and keeps the check
 * queued.
 */
export function resolvePSRNow(
  session: IGameSession,
  options: {
    readonly unitId: string;
    readonly d6Roller: D6Roller;
    readonly grid?: IHexGrid;
    readonly hex?: IHexCoordinate;
    readonly due?: (pending: readonly IPendingPSR[]) => readonly IPendingPSR[];
    readonly beforeFailure?: (session: IGameSession) => IGameSession;
    readonly fallOverride?: () => IFallOverride | undefined;
  },
): IGameSession {
  const { unitId, d6Roller, grid, beforeFailure, fallOverride } = options;
  const { turn, phase } = session.currentState;
  const context = createPsrUnitResolutionContext(
    session,
    unitId,
    d6Roller,
    turn,
    phase,
    grid,
    duringItsMove,
  );
  if (!context) return session;
  const { hex, due = (pending) => pending.slice(-1) } = options;
  const pendingPSRs = due(context.pendingPSRs);
  if (pendingPSRs.length === 0) return session;
  return resolvePendingPsrForUnit(session, {
    ...context,
    ground: { ...context.ground, hex },
    pendingPSRs,
    beforeFailure,
    fallOverride,
  });
}

function createPsrUnitResolutionContext(
  session: IGameSession,
  unitId: string,
  d6Roller: D6Roller,
  turn: number,
  phase: IGameSession['currentState']['phase'],
  grid: IHexGrid | undefined,
  seen: (unit: IUnitGameState) => IUnitGameState = (unit) => unit,
): IPsrUnitResolutionContext | undefined {
  const unitState = seen(entryAt(session.currentState.units, unitId));
  if (unitState.destroyed || unitState.hasEjected) return undefined;

  const pendingPSRs = unitState.pendingPSRs ?? [];
  if (pendingPSRs.length === 0) return undefined;

  const unit = session.units.find((entry) => entry.id === unitId);
  if (!unit) return undefined;
  // Only a standing Mek rolls: a prone one has already fallen
  // (MegaMek 48fcb2f64 TWGameManager.java:18360).
  // A QuadVee that changes mode can fall until the phase ends (QuadVee.java:401-405).
  const convertingNow =
    phase === GamePhase.Movement && unitState.convertedThisTurn === true;
  if (
    !canFall(
      { ...unitState, unitType: unitState.unitType ?? unit.unitType },
      convertingNow ? { convertingNow } : undefined,
    )
  )
    return undefined;

  return {
    turn,
    phase,
    unitId,
    unitState,
    unit,
    pendingPSRs,
    componentDamage:
      unitState.componentDamage ?? buildDefaultComponentDamageState(),
    d6Roller,
    grid,
    ground: { grid: effectiveSessionGrid(session, grid) },
  };
}

/** The dice of a piloting check: the first die of each pair rolled. */
export function createD6Roller(diceRoller: DiceRoller): D6Roller {
  return () => {
    const roll = diceRoller();
    return itemAt(roll.dice, 0);
  };
}

function resolvePendingPsrForUnit(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
): IGameSession {
  if (
    isGyroDestroyedForType(
      context.componentDamage,
      context.unitState.gyroType ?? context.unit.gyroType,
      { optionalRules: session.config.optionalRules },
    )
  ) {
    return resolveDestroyedGyroPsr(session, context);
  }

  return resolveBatchedPsr(session, context);
}

/** The skill of who drives now. */
const pilotingOf = ({ unit, unitState }: IPsrUnitResolutionContext): number =>
  unitState.piloting ?? unit.piloting;

function resolveDestroyedGyroPsr(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
): IGameSession {
  let currentSession = appendAutomaticGyroPsrResolutions(session, context);
  currentSession = context.beforeFailure?.(currentSession) ?? currentSession;

  currentSession = appendUnitFall(currentSession, {
    unitId: context.unitId,
    pilotingTarget: pilotingOf(context) + DESTROYED_GYRO_FALL_MODIFIER,
    d6Roller: context.d6Roller,
    grid: context.grid,
    drop: context.pendingPSRs[0]?.fallDrop,
    reason: context.pendingPSRs[0]?.reason ?? 'gyro_destroyed',
    reasonCode: context.pendingPSRs[0]?.reasonCode,
    ...context.fallOverride?.(),
  });

  return currentSession;
}

function appendAutomaticGyroPsrResolutions(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
): IGameSession {
  let currentSession = session;

  for (const pending of context.pendingPSRs) {
    currentSession = appendPsrResolved(currentSession, context, {
      automaticFailure: true,
      roll: 0,
      modifiers: 0,
      passed: false,
      reason: pending.reason,
      reasonCode: pending.reasonCode,
    });
  }

  return currentSession;
}

function resolveBatchedPsr(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
): IGameSession {
  const batchResult = resolveAllPSRs({
    pilotingSkill: pilotingOf(context),
    pendingPSRs: context.pendingPSRs,
    componentDamage: context.componentDamage,
    pilotWounds: context.unitState.pilotWounds,
    diceRoller: context.d6Roller,
    ...buildPsrUnitModifierInputs(
      context.unitState,
      context.ground,
      context.unit,
    ),
    optionalRules: session.config.optionalRules,
  });

  let currentSession = appendBatchedPsrResults(session, context, batchResult);
  currentSession = appendClearedPsrResults(
    currentSession,
    context,
    batchResult,
  );

  return appendBatchedPsrAftermath(currentSession, context, batchResult);
}

function appendBatchedPsrResults(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
  batchResult: IPSRBatchResult,
): IGameSession {
  let currentSession = session;

  for (const result of batchResult.results) {
    currentSession = appendPsrResolved(currentSession, context, {
      ...projectPsrResolutionTarget(result),
      roll: result.roll,
      modifiers: psrModifierTotal(result),
      reason: result.psr.reason,
      reasonCode: result.psr.reasonCode,
    });
  }

  return currentSession;
}

function appendClearedPsrResults(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
  batchResult: IPSRBatchResult,
): IGameSession {
  let currentSession = session;

  for (const cleared of batchResult.clearedPSRs) {
    currentSession = appendPsrResolved(currentSession, context, {
      targetNumber: 0,
      roll: 0,
      modifiers: 0,
      passed: false,
      reason: cleared.reason,
      reasonCode: cleared.reasonCode,
    });
  }

  return currentSession;
}

function appendBatchedPsrAftermath(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
  batchResult: IPSRBatchResult,
): IGameSession {
  if (!batchResult.unitStuck && !batchResult.unitFell) return session;
  const failedSession = context.beforeFailure?.(session) ?? session;

  if (batchResult.unitStuck) {
    return appendUnitStuckForPsrFailure(failedSession, context, batchResult);
  }

  const failed = firstFailedPsr(batchResult);
  return appendUnitFall(failedSession, {
    unitId: context.unitId,
    pilotingTarget:
      pilotingOf(context) + (failed ? psrModifierTotal(failed) : 0),
    d6Roller: context.d6Roller,
    grid: context.grid,
    drop: failed?.psr.fallDrop,
    ...fallReasonForFailedPsr(context, batchResult),
    ...context.fallOverride?.(),
  });
}

function appendPsrResolved(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
  details: IPsrEventResolutionDetails,
): IGameSession {
  const sequence = session.events.length;
  return appendEvent(
    session,
    createPSRResolvedEvent({
      gameId: session.id,
      sequence,
      turn: context.turn,
      phase: context.phase,
      unitId: context.unitId,
      ...details,
    }),
  );
}

function appendUnitStuckForPsrFailure(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
  batchResult: IPSRBatchResult,
): IGameSession {
  const reason = fallReasonForFailedPsr(context, batchResult);
  const failedPsr = firstFailedPsr(batchResult)?.psr;
  const sequence = session.events.length;

  return appendEvent(
    session,
    createUnitStuckEvent({
      gameId: session.id,
      sequence,
      turn: context.turn,
      phase: context.phase,
      unitId: context.unitId,
      ...(reason.reason !== undefined ? { reason: reason.reason } : {}),
      ...(reason.reasonCode !== undefined
        ? { reasonCode: reason.reasonCode }
        : {}),
      ...(failedPsr && failedBogDownGrantsJumpUnstick(failedPsr)
        ? { canUnstickByJumping: true as const }
        : {}),
    }),
  );
}

function fallReasonForFailedPsr(
  context: IPsrUnitResolutionContext,
  batchResult: IPSRBatchResult,
): IPsrFallReason {
  const failedPsr = firstFailedPsr(batchResult);

  return {
    reason: failedPsr?.psr.reason ?? context.pendingPSRs[0]?.reason,
    reasonCode: failedPsr?.psr.reasonCode ?? context.pendingPSRs[0]?.reasonCode,
  };
}

function firstFailedPsr(batchResult: IPSRBatchResult): IPSRResult | undefined {
  return batchResult.failedResult ?? batchResult.results.find((r) => !r.passed);
}

function psrModifierTotal(result: IPSRResult): number {
  return result.modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
}
