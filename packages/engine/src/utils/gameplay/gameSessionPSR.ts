import type {
  ICombatLog,
  IGameSession,
  IHexGrid,
  IMovementCapability,
  IPSRTriggeredPayload,
  MovementType,
  StandUpMode,
} from '@/types/gameplay';

import { GameEventType, PSRTrigger } from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import { type DiceRoller } from './diceTypes';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitStoodEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { roll2d6 as rollDice } from './hitLocation';
import { queueLostLegPSRs } from './lostLegFall';
import { standingMover } from './movement/sprint';
import { canFall } from './movement/terrainPsrTriggers';
import { hasPilotingAptitude, rollSkillCheck } from './naturalAptitude';
import { checkPhaseDamagePSR, createStandingUpPSR } from './pilotingSkillRolls';
import { effectiveSessionGrid } from './sessionTerrain';
import { projectRosterStandUpPsr } from './standUpRules';
import { appendUnitFall } from './unitFall';

/** Queue what this phase's damage asks for: lost legs, and 20 damage or more. */
export function checkAndQueueDamagePSRs<Log extends ICombatLog>(
  session: Log,
): Log {
  let currentSession = queueLostLegPSRs(session);
  const { turn, phase } = currentSession.currentState;
  const unitIds = Object.keys(currentSession.currentState.units);

  for (const unitId of unitIds) {
    const unitState = entryAt(currentSession.currentState.units, unitId);
    if (unitState.destroyed || unitState.hasEjected) continue;

    const unit = currentSession.units?.find((entry) => entry.id === unitId);
    const damagePSR = checkPhaseDamagePSR(unitState);
    // Only a standing Mek is asked (MegaMek 48fcb2f64 TWGameManager.java:17845).
    if (
      damagePSR &&
      canFall({ ...unitState, unitType: unitState.unitType ?? unit?.unitType })
    ) {
      const hasPendingDamagePSR = unitState.pendingPSRs?.some(
        (psr) => psr.reasonCode === PSRTrigger.PhaseDamage20Plus,
      );
      // Pending entries have no phase metadata. Use their trigger envelopes
      // so a pending weapon-phase PSR cannot suppress a physical-phase PSR.
      if (
        hasPendingDamagePSR &&
        currentSession.events.some((event) => {
          if (
            event.type !== GameEventType.PSRTriggered ||
            event.turn !== turn ||
            event.phase !== phase
          )
            return false;
          const payload = event.payload as IPSRTriggeredPayload;
          return (
            payload.unitId === unitId &&
            payload.reasonCode === PSRTrigger.PhaseDamage20Plus
          );
        })
      )
        continue;

      const sequence = currentSession.events.length;
      // Per `denormalize-event-envelope-and-close-emission-contract-gaps`
      // (piloting-skill-rolls delta): carry the unit's base piloting
      // skill onto the trigger event so consumers can render the full
      // PSR target-number arithmetic without joining to the unit
      // record. It is the unmodified skill of who drives now.
      currentSession = appendEvent(
        currentSession,
        createPSRTriggeredEvent({
          gameId: currentSession.id,
          sequence,
          turn,
          phase,
          unitId,
          reason: damagePSR.reason,
          additionalModifier: damagePSR.additionalModifier,
          triggerSource: damagePSR.triggerSource,
          basePilotingSkill: unitState.piloting ?? unit?.piloting,
          reasonCode: damagePSR.reasonCode,
        }),
      );
    }
  }

  return currentSession;
}

export { resolvePendingPSRs } from './gameSessionPSRResolution';

/**
 * Prone unit attempts to stand.
 * Enqueues an `AttemptStand` PSR trigger, immediately rolls, and on
 * success emits `UnitStood` (clears prone). On failure the unit falls again
 * where it stands, with the damage and pilot roll of any other fall (MegaMek
 * 48fcb2f64 MovePathHandler.java:3037-3066). A unit that cannot stand at all
 * stays down without falling.
 *
 * Caller decides when (movement phase). `recordFailedMove` appends the move
 * that a failed attempt used up. It runs before the fall, because a fall can
 * destroy the unit or knock its pilot out, and neither can then move.
 * `movementType` is the move this stand-up starts, when already declared.
 */
export function attemptStandUp(
  session: IGameSession,
  unitId: string,
  diceRoller: DiceRoller = rollDice,
  standUpMode: StandUpMode = 'normal',
  movementCapability?: IMovementCapability,
  grid?: IHexGrid,
  recordFailedMove?: (session: IGameSession) => IGameSession,
  movementType?: MovementType,
): IGameSession {
  const { turn } = session.currentState;
  const phase = session.currentState.phase;
  const unitState = session.currentState.units[unitId];
  if (!unitState || !unitState.prone || unitState.destroyed) {
    return session;
  }
  const unit = session.units.find((u) => u.id === unitId);
  if (!unit) return session;
  const piloting = unitState.piloting ?? unit.piloting;

  let currentSession = session;

  const psr = createStandingUpPSR(unitId);
  const standUpPsr = projectRosterStandUpPsr(
    standingMover(unitState, movementType),
    unit,
    movementCapability,
    standUpMode,
    session.config.optionalRules,
    effectiveSessionGrid(session, grid),
  );

  if (!standUpPsr.required && !standUpPsr.impossibleReason) {
    const stoodSeq = currentSession.events.length;
    return appendEvent(
      currentSession,
      createUnitStoodEvent(
        currentSession.id,
        stoodSeq,
        turn,
        phase,
        unitId,
        0,
        0,
        standUpPsr.automaticSuccessReason,
      ),
    );
  }

  // 1. Emit PSRTriggered so the reducer pushes the PSR onto the queue.
  const triggeredSeq = currentSession.events.length;
  currentSession = appendEvent(
    currentSession,
    createPSRTriggeredEvent({
      gameId: currentSession.id,
      sequence: triggeredSeq,
      turn,
      phase,
      unitId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: piloting,
      reasonCode: psr.reasonCode,
    }),
  );

  // 2. Roll the PSR with the same modifier projection the map exposes.
  //    Impossible stand-up targets resolve as automatic failures.
  const tn = standUpPsr.targetNumber ?? piloting;
  const roll = standUpPsr.impossibleReason
    ? { total: 0, dice: [0, 0] as const }
    : rollSkillCheck(diceRoller, hasPilotingAptitude(unitState.abilities));
  const passed = !standUpPsr.impossibleReason && roll.total >= tn;

  const resolvedSeq = currentSession.events.length;
  currentSession = appendEvent(
    currentSession,
    createPSRResolvedEvent({
      gameId: currentSession.id,
      sequence: resolvedSeq,
      turn,
      phase,
      unitId,
      ...(standUpPsr.impossibleReason
        ? { automaticFailure: true as const, passed: false as const }
        : { targetNumber: tn, passed }),
      roll: roll.total,
      modifiers: standUpPsr.modifier,
      reason: standUpPsr.impossibleReason ?? psr.reason,
      reasonCode: psr.reasonCode,
    }),
  );

  // 3. On success, emit UnitStood. A failed roll is a fall.
  if (!passed && recordFailedMove) {
    currentSession = recordFailedMove(currentSession);
  }
  if (!passed && !standUpPsr.impossibleReason) {
    return appendUnitFall(currentSession, {
      unitId,
      pilotingTarget: tn,
      d6Roller: () => itemAt(diceRoller().dice, 0),
      grid,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
    });
  }
  if (passed) {
    const stoodSeq = currentSession.events.length;
    currentSession = appendEvent(
      currentSession,
      createUnitStoodEvent(
        currentSession.id,
        stoodSeq,
        turn,
        phase,
        unitId,
        roll.total,
        tn,
      ),
    );
  }

  return currentSession;
}
