import type {
  IComponentDamageState,
  IGameSession,
  IGameUnit,
  IHexGrid,
  IPendingPSR,
  IPSRResolvedPayload,
  IPSRResolutionTarget,
  IUnitGameState,
} from '@/types/gameplay';

import { entryAt, itemAt } from '@/utils/indexed';

import { type D6Roller, type DiceRoller } from './diceTypes';
import { createPSRResolvedEvent, createUnitStuckEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { failedBogDownGrantsJumpUnstick } from './movement/stuckState';
import { canFall } from './movement/terrainPsrTriggers';
import {
  isGyroDestroyed,
  type IPSRBatchResult,
  type IPSRResult,
  resolveAllPSRs,
} from './pilotingSkillRolls';
import { projectPsrResolutionTarget } from './pilotingSkillRolls/eventTargets';
import { buildPsrUnitModifierInputs } from './pilotingSkillRolls/unitModifierInputs';
import { appendUnitFall } from './unitFall';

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
}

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
 * a fall reads the board the battle recorded.
 */
export function resolvePendingPSRs(
  session: IGameSession,
  diceRoller: DiceRoller,
  grid?: IHexGrid,
): IGameSession {
  let currentSession = session;
  const { turn, phase } = currentSession.currentState;
  const unitIds = Object.keys(currentSession.currentState.units);

  for (const unitId of unitIds) {
    const context = createPsrUnitResolutionContext(
      currentSession,
      unitId,
      diceRoller,
      turn,
      phase,
      grid,
    );
    if (!context) continue;

    currentSession = resolvePendingPsrForUnit(currentSession, context);
  }

  return currentSession;
}

function createPsrUnitResolutionContext(
  session: IGameSession,
  unitId: string,
  diceRoller: DiceRoller,
  turn: number,
  phase: IGameSession['currentState']['phase'],
  grid: IHexGrid | undefined,
): IPsrUnitResolutionContext | undefined {
  const unitState = entryAt(session.currentState.units, unitId);
  if (unitState.destroyed) return undefined;

  const pendingPSRs = unitState.pendingPSRs ?? [];
  if (pendingPSRs.length === 0) return undefined;

  const unit = session.units.find((entry) => entry.id === unitId);
  if (!unit) return undefined;
  // Only a standing Mek rolls: a prone one has already fallen
  // (MegaMek 48fcb2f64 TWGameManager.java:18360).
  if (!canFall({ ...unitState, unitType: unitState.unitType ?? unit.unitType }))
    return undefined;

  return {
    turn,
    phase,
    unitId,
    unitState,
    unit,
    pendingPSRs,
    componentDamage:
      unitState.componentDamage ?? createDefaultComponentDamage(),
    d6Roller: createD6Roller(diceRoller),
    grid,
  };
}

export function createDefaultComponentDamage(): IComponentDamageState {
  return {
    engineHits: 0,
    gyroHits: 0,
    sensorHits: 0,
    lifeSupport: 0,
    cockpitHit: false,
    actuators: {},
    weaponsDestroyed: [],
    heatSinksDestroyed: 0,
    jumpJetsDestroyed: 0,
  };
}

function createD6Roller(diceRoller: DiceRoller): D6Roller {
  return () => {
    const roll = diceRoller();
    return itemAt(roll.dice, 0);
  };
}

function resolvePendingPsrForUnit(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
): IGameSession {
  if (isGyroDestroyed(context.componentDamage)) {
    return resolveDestroyedGyroPsr(session, context);
  }

  return resolveBatchedPsr(session, context);
}

function resolveDestroyedGyroPsr(
  session: IGameSession,
  context: IPsrUnitResolutionContext,
): IGameSession {
  let currentSession = appendAutomaticGyroPsrResolutions(session, context);

  currentSession = appendUnitFall(currentSession, {
    unitId: context.unitId,
    pilotingTarget: context.unit.piloting + DESTROYED_GYRO_FALL_MODIFIER,
    d6Roller: context.d6Roller,
    grid: context.grid,
    drop: context.pendingPSRs[0]?.fallDrop,
    reason: context.pendingPSRs[0]?.reason ?? 'gyro_destroyed',
    reasonCode: context.pendingPSRs[0]?.reasonCode,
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
  const batchResult = resolveAllPSRs(
    context.unit.piloting,
    context.pendingPSRs,
    context.componentDamage,
    context.unitState.pilotWounds,
    context.d6Roller,
    buildPsrUnitModifierInputs(context.unitState, context.unit),
  );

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
  if (batchResult.unitStuck) {
    return appendUnitStuckForPsrFailure(session, context, batchResult);
  }

  if (batchResult.unitFell) {
    const failed = firstFailedPsr(batchResult);
    return appendUnitFall(session, {
      unitId: context.unitId,
      pilotingTarget:
        context.unit.piloting + (failed ? psrModifierTotal(failed) : 0),
      d6Roller: context.d6Roller,
      grid: context.grid,
      drop: failed?.psr.fallDrop,
      ...fallReasonForFailedPsr(context, batchResult),
    });
  }

  return session;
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
