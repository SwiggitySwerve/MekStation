import {
  GameEventType,
  GamePhase,
  type IFallOnUnit,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
  type IPhysicalDisplacement,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import type { DiceRoller } from './diceTypes';
import type { IPhysicalAttackContext } from './gameSessionPhysicalHelpers';

import { appendSwarmOrderEvents } from './battlearmor/swarmSession';
import { settleFallsOnUnits } from './fallOnUnit';
import {
  createPhysicalAttackResolvedEvent,
  createUnitDestroyedEvent,
} from './gameEvents';
import { hasUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import { appendPhysicalAttackDamageEvents } from './gameSessionPhysicalDamageEvents';
import {
  computeResolvedPhysicalDisplacementOutcome,
  dfaMissDropsAttacker,
  friendlyUnitIdsForDisplacement,
} from './gameSessionPhysicalDisplacement';
import {
  appendDfaMissFallDamage,
  appendShovedUnitFalls,
} from './gameSessionPhysicalFalls';
import { buildPhysicalAttackInput } from './gameSessionPhysicalInput';
import { appendPhysicalAttackPsrEvents } from './gameSessionPhysicalPsrEvents';
import {
  appendInvalidPhysicalResolution,
  departedTargetReason,
  selectedINarcPodForBrushOff,
  weaponPhase,
} from './gameSessionPhysicalSupport';
import { appendDisplacementMines } from './minefields/sessionMines';
import { gridWithGroundedDropShips } from './movement/occupancy';
import {
  physicalTargetObjectInvalidReason,
  resolvePhysicalAttack,
  sourceContainsGroundedDropShip,
} from './physicalAttacks';
import { rollChainWhipSnare } from './physicalAttacks/chainWhip';
import { withHeadHitEdge } from './physicalAttacks/resolution';
import { zweihanderCriticalLocations } from './physicalAttacks/zweihander';
import { physicalWindowStart } from './physicalTiming';

type UnitState = IGameSession['currentState']['units'][string];

export function physicalAttackDeclarationsForCurrentTurn(
  session: IGameSession,
): readonly IGameEvent[] {
  const { turn } = session.currentState;
  const start = physicalWindowStart(session.currentState);
  // Leg and swarm attacks of the weapon phase are resolved there.
  const inWeaponPhase = weaponPhase(session) !== undefined;
  return session.events.filter(
    (event) =>
      event.type === GameEventType.PhysicalAttackDeclared &&
      event.turn === turn &&
      (event.phase === GamePhase.WeaponAttack) === inWeaponPhase &&
      (!start || event.sequence > start),
  );
}

export function resolvePhysicalAttackDeclaration(options: {
  readonly session: IGameSession;
  readonly declaration: IGameEvent;
  readonly contextByAttacker: Map<string, IPhysicalAttackContext>;
  readonly diceRoller: DiceRoller;
  readonly grid?: IHexGrid;
  readonly turn: number;
}): IGameSession {
  const { contextByAttacker, declaration, diceRoller, grid, turn } = options;
  let currentSession = options.session;
  const payload = declaration.payload as IPhysicalAttackDeclaredPayload;
  const context = contextByAttacker.get(payload.attackerId);
  if (!context) return currentSession;

  const attackerState = currentSession.currentState.units[payload.attackerId];
  if (!attackerState) return currentSession;

  const targetStateOrReason = resolvedTargetOrInvalidReason(
    currentSession,
    payload,
    context,
  );
  if (typeof targetStateOrReason === 'string') {
    return appendInvalidPhysicalResolution(
      currentSession,
      turn,
      payload,
      targetStateOrReason,
    );
  }

  const targetState = targetStateOrReason;
  const targetContext = contextByAttacker.get(payload.targetId);
  const targetUnit = currentSession.units.find(
    (unit) => unit.id === payload.targetId,
  );
  const d6Roller = () => {
    const roll = diceRoller();
    return itemAt(roll.dice, 0);
  };
  const input = buildPhysicalAttackInput({
    session: currentSession,
    attackerId: payload.attackerId,
    targetId: payload.targetId,
    attackType: payload.attackType,
    context,
    attackerState,
    targetState,
    targetContext,
    limb: payload.limb ?? context.limb,
    twoHandedZweihander:
      payload.twoHandedZweihander ?? context.twoHandedZweihander,
    hitTableOverride: payload.hitTable,
    grid,
    deriveThrashBlockingTerrains: true,
  });
  const result = withHeadHitEdge(
    resolvePhysicalAttack(input, d6Roller),
    attackerState,
    targetState,
    turn,
    d6Roller,
  );
  // An earlier strike may have moved either unit out of reach. An invalid
  // declaration consumes the activation without moving or dropping anyone.
  if (
    currentSession.currentState.sequencedTurns &&
    result.restrictionReasonCode
  ) {
    return appendInvalidPhysicalResolution(
      currentSession,
      turn,
      payload,
      result.restrictionReasonCode,
    );
  }
  const displacementOutcome = computeResolvedPhysicalDisplacementOutcome({
    grid:
      grid &&
      gridWithGroundedDropShips(grid, currentSession.currentState.units),
    attackType: payload.attackType,
    attacker: attackerState,
    target: targetState,
    hit: result.hit,
    d6Roller,
    friendlyUnitIds: friendlyUnitIdsForDisplacement(
      currentSession.currentState.units,
      targetState,
    ),
    targetSourceContainsGroundedDropShip: sourceContainsGroundedDropShip(
      Object.values(currentSession.currentState.units),
      targetState,
    ),
    blockerStepOutDecision: payload.blockerStepOutDecision,
    liveUnits: currentSession.currentState.sequencedTurns
      ? currentSession.currentState.units
      : undefined,
  });
  const { displacements, fallsOnUnits } = settleFallsOnUnits(
    displacementOutcome.displacements,
    {
      grid,
      units: currentSession.currentState.units,
      roster: currentSession.units,
      attackerId: payload.attackerId,
      d6Roller,
    },
  );
  const impossibleDisplacementDestroyedUnitId =
    displacementOutcome.impossibleDisplacementDestroyedUnitId;
  const chargeHitDisplacementBlocked =
    result.hit &&
    payload.attackType === 'charge' &&
    Boolean(grid) &&
    displacements.length === 0;
  const dfaMissFallApplies =
    !result.hit &&
    payload.attackType === 'dfa' &&
    impossibleDisplacementDestroyedUnitId !== payload.attackerId &&
    dfaMissDropsAttacker(displacements, payload.attackerId);

  currentSession = appendResolvedEvent({
    session: currentSession,
    turn,
    payload,
    result,
    displacements,
    fallsOnUnits,
    context,
    targetState,
  });
  currentSession = appendPhysicalAttackDamageEvents({
    session: currentSession,
    turn,
    payload,
    result,
    attackerState,
    targetState,
    d6Roller,
    grid,
  });
  currentSession = appendPhysicalCriticalChecks(currentSession, {
    unitId: payload.attackerId,
    sourceUnitId: payload.attackerId,
    locations: zweihanderCriticalLocations(
      input,
      result,
      payload.limb ?? context.limb,
    ),
    d6Roller,
  });
  currentSession = appendSwarmOrderEvents(currentSession, payload, result);
  const targetSnared = rollChainWhipSnare(
    input,
    result,
    entryAt(currentSession.currentState.units, payload.targetId),
    d6Roller,
  );
  currentSession = appendPhysicalAttackPsrEvents({
    targetSnared,
    session: currentSession,
    turn,
    payload,
    result,
    targetBasePilotingSkill: targetUnit?.piloting,
    attackerBasePilotingSkill: context.pilotingSkill,
    displacements,
    impossibleDisplacementDestroyedUnitId,
    chargeHitDisplacementBlocked,
    dfaMissFallApplies,
    grid,
  });

  currentSession = appendShovedUnitFalls(currentSession, {
    attackerId: payload.attackerId,
    displacements,
    fallsOnUnits,
    d6Roller,
    grid,
  });

  if (dfaMissFallApplies) {
    currentSession = appendDfaMissFallDamage(currentSession, {
      attackerId: payload.attackerId,
      attackerTonnage: context.attackerTonnage,
      attackerPilotingSkill: context.pilotingSkill,
      d6Roller,
      grid,
    });
  }

  currentSession = appendDisplacementMines(currentSession, {
    grid,
    displacements,
    d6Roller,
  });

  return appendImpossibleDisplacementDestruction({
    session: currentSession,
    turn,
    payload,
    impossibleDisplacementDestroyedUnitId,
  });
}

function resolvedTargetOrInvalidReason(
  session: IGameSession,
  payload: IPhysicalAttackDeclaredPayload,
  context: IPhysicalAttackContext,
): UnitState | string {
  const targetState = session.currentState.units[payload.targetId];
  if (!targetState) {
    return (
      physicalTargetObjectInvalidReason(
        payload.attackType,
        context.targetObjectType,
      ) ?? 'TargetMissing'
    );
  }
  return departedTargetReason(targetState) ?? targetState;
}

function appendResolvedEvent(options: {
  readonly session: IGameSession;
  readonly turn: number;
  readonly payload: IPhysicalAttackDeclaredPayload;
  readonly result: ReturnType<typeof resolvePhysicalAttack>;
  readonly displacements: readonly IPhysicalDisplacement[];
  readonly fallsOnUnits: readonly IFallOnUnit[];
  readonly context: IPhysicalAttackContext;
  readonly targetState: UnitState;
}): IGameSession {
  const {
    context,
    displacements,
    fallsOnUnits,
    payload,
    result,
    session,
    targetState,
    turn,
  } = options;
  return appendEvent(
    session,
    createPhysicalAttackResolvedEvent(
      session.id,
      session.events.length,
      turn,
      payload.attackerId,
      payload.targetId,
      payload.attackType,
      result.roll,
      result.toHitNumber,
      result.hit,
      result.hit ? result.targetDamage : undefined,
      result.hit ? result.hitLocation : result.restrictionReasonCode,
      undefined,
      displacements.length > 0 ? displacements : undefined,
      result.automaticHit,
      result.automaticHitReason,
      selectedINarcPodForBrushOff(payload.attackType, context, targetState),
      fallsOnUnits.length > 0 ? fallsOnUnits : undefined,
      weaponPhase(session),
    ),
  );
}

function appendImpossibleDisplacementDestruction(options: {
  readonly session: IGameSession;
  readonly turn: number;
  readonly payload: IPhysicalAttackDeclaredPayload;
  readonly impossibleDisplacementDestroyedUnitId?: string;
}): IGameSession {
  const { impossibleDisplacementDestroyedUnitId, payload, session, turn } =
    options;
  if (
    impossibleDisplacementDestroyedUnitId === undefined ||
    session.currentState.units[impossibleDisplacementDestroyedUnitId]
      ?.destroyed ||
    hasUnitDestroyedEvent(session, impossibleDisplacementDestroyedUnitId)
  ) {
    return session;
  }

  return appendEvent(
    session,
    createUnitDestroyedEvent(
      session.id,
      session.events.length,
      turn,
      GamePhase.PhysicalAttack,
      impossibleDisplacementDestroyedUnitId,
      'impossible_displacement',
      impossibleDisplacementDestroyedUnitId === payload.targetId
        ? { killerUnitId: payload.attackerId }
        : undefined,
    ),
  );
}
