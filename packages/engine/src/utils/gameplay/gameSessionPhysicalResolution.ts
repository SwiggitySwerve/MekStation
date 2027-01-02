import {
  GameEventType,
  GamePhase,
  type IFallOnUnit,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
  type IPhysicalDisplacement,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { DiceRoller } from './diceTypes';
import type { IPhysicalAttackContext } from './gameSessionPhysicalHelpers';

import { appendSwarmOrderEvents } from './battlearmor/swarmSession';
import { skillsInBattle } from './crewSeats';
import { settleFallsOnUnits } from './fallOnUnit';
import {
  createPhysicalAttackResolvedEvent,
  createUnitDestroyedEvent,
} from './gameEvents';
import { hasUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { breakWallsOfShoves } from './gameSessionForcedWall';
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
import { createD6Roller } from './gameSessionPSRResolution';
import { appendDisplacementMines } from './minefields/sessionMines';
import { gridWithGroundedDropShips } from './movement/occupancy';
import {
  physicalTargetObjectInvalidReason,
  resolvePhysicalAttack,
  sourceContainsGroundedDropShip,
} from './physicalAttacks';
import {
  chainWhipGripsToCheck,
  rollChainWhipGrapple,
  rollChainWhipHold,
  rollChainWhipSnare,
} from './physicalAttacks/chainWhip';
import { clubOutcome } from './physicalAttacks/clubs';
import { withHeadHitEdge } from './physicalAttacks/resolution';
import {
  whereItStood,
  withBuildingsAsDeclared,
} from './physicalAttacks/terrain';
import { zweihanderCriticalLocations } from './physicalAttacks/zweihander';
import { physicalWindowStart } from './physicalTiming';
import { appendDischarge } from './taserHits';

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
  const d6Roller = createD6Roller(diceRoller);
  const now = buildPhysicalAttackInput({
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
  });
  const before = (unit: UnitState) =>
    whereItStood(currentSession.events, declaration.sequence, unit);
  const built = withBuildingsAsDeclared(
    now,
    grid,
    before(attackerState),
    before(targetState),
  );
  // A target that an earlier blow of this phase dropped is struck as it was
  // declared: MegaMek takes every to-hit before any blow lands
  // (TWGameManager.java:12233-12240). Its levels are not checked again.
  const fellSince = currentSession.events.some(
    (event) =>
      event.type === GameEventType.UnitFell &&
      event.sequence > declaration.sequence &&
      (event.payload as { unitId: string }).unitId === payload.targetId,
  );
  const input = fellSince ? { ...built, elevationContext: undefined } : built;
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

  const beforeBlow = currentSession.events.length;
  currentSession = appendResolvedEvent({
    session: currentSession,
    turn,
    payload,
    result,
    club: clubOutcome(input, result),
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
  if (result.hit && payload.attackType === 'frenzy')
    currentSession = appendDischarge(
      currentSession,
      { ...payload, damage: result.targetDamage },
      grid,
      d6Roller,
    );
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
  const grapple = rollChainWhipGrapple(
    input,
    result,
    entryAt(currentSession.currentState.units, payload.attackerId),
    entryAt(currentSession.currentState.units, payload.targetId),
    currentSession.events.slice(beforeBlow),
    d6Roller,
  );
  if (grapple) currentSession = appendChainWhipRoll(currentSession, grapple);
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
    targetBasePilotingSkill: skillsInBattle(currentSession, payload.targetId)
      .piloting,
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
  currentSession = breakWallsOfShoves(currentSession, {
    displacements,
    moverId: payload.attackerId,
    grid,
    d6Roller,
    phase: currentSession.currentState.phase,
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

function appendChainWhipRoll(
  session: IGameSession,
  payload: IPhysicalAttackResolvedPayload,
): IGameSession {
  return appendEvent(
    session,
    createPhysicalAttackResolvedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      ...payload,
    }),
  );
}

/** Rolls to keep each older chain whip grip as the physical phase ends. */
export function appendChainWhipHoldChecks(
  session: IGameSession,
  contextByAttacker: Map<string, IPhysicalAttackContext>,
  diceRoller: DiceRoller,
  grid?: IHexGrid,
): IGameSession {
  const d6Roller = createD6Roller(diceRoller);
  return chainWhipGripsToCheck(session.currentState).reduce(
    (current, holder) => {
      const targetId = entryAt(
        current.currentState.units,
        holder.id,
      ).grappledUnitId;
      const context = contextByAttacker.get(holder.id);
      const targetState = current.currentState.units[targetId ?? ''];
      if (!targetId || !context || !targetState) return current;
      const attack = buildPhysicalAttackInput({
        session: current,
        attackerId: holder.id,
        targetId,
        attackType: 'grapple',
        context,
        attackerState: holder,
        targetState,
        targetContext: contextByAttacker.get(targetId),
        grid,
      });
      return appendChainWhipRoll(
        current,
        rollChainWhipHold(attack, holder, targetState, d6Roller),
      );
    },
    session,
  );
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
  readonly club: ReturnType<typeof clubOutcome>;
}): IGameSession {
  const {
    club,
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
    createPhysicalAttackResolvedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      attackerId: payload.attackerId,
      targetId: payload.targetId,
      attackType: payload.attackType,
      roll: result.roll,
      toHitNumber: result.toHitNumber,
      hit: result.hit,
      damage: result.hit ? result.targetDamage : undefined,
      location: result.hit ? result.hitLocation : result.restrictionReasonCode,
      displacements: displacements.length > 0 ? displacements : undefined,
      automaticHit: result.automaticHit,
      automaticHitReason: result.automaticHitReason,
      selectedINarcPod: selectedINarcPodForBrushOff(
        payload.attackType,
        context,
        targetState,
      ),
      fallsOnUnits: fallsOnUnits.length > 0 ? fallsOnUnits : undefined,
      phase: weaponPhase(session),
      ...club,
    }),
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
