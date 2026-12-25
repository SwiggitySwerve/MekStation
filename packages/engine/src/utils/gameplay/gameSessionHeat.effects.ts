import {
  getAmmoExplosionTN,
  getMaxTechPilotHeatDamageAvoidTN,
  getPilotHeatDamage,
  getShutdownTN,
} from '@/constants/heat';
import {
  GamePhase,
  type IAmmoSlotState,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import type {
  HeatCriticalContext,
  HeatPhaseUnitContext,
  HeatPhaseUnitState,
} from './gameSessionHeat.types';

import { buildDefaultComponentDamageState } from './componentDamage';
import { crewRoster, techOfficerHeatModifier } from './crewSeats';
import {
  PILOT_DEATH_WOUND_THRESHOLD,
  resolvePilotConsciousnessCheck,
} from './damage';
import {
  createPilotHitEvent,
  createPSRTriggeredEvent,
  createShutdownCheckEvent,
  createStartupAttemptEvent,
} from './gameEvents';
import { appendAmmoBinExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { appendEvent } from './gameSessionCore';
import { emitHeatCriticalEvents } from './gameSessionHeat.criticalEvents';
import { createD6RollerFromDiceRoller } from './gameSessionHeat.helpers';
import { appendHeatSourcesAndDissipation } from './gameSessionHeat.sources';
import { resolveMaxTechHeatCriticalDamage } from './heatCriticalDamage';
import { hasPilotingAptitude, rollSkillCheck } from './naturalAptitude';
import { createShutdownPSR } from './pilotingSkillRolls/environmentFactories';
import { lifeSupportHeat } from './quirkModifiers';
import {
  canAttemptHeatStartup,
  canRollHeatStartup,
  getHeatShutdownCheck,
  getHeatStartupShutdownAction,
} from './shutdownStartup';
import { hasSPA } from './spaModifiers';

function appendStartupAttemptIfEligible(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  finalHeat: number,
): IGameSession {
  const stateAfterDissipation = entryAt(
    session.currentState.units,
    context.unitId,
  );
  if (!canAttemptHeatStartup(stateAfterDissipation, finalHeat)) {
    return session;
  }

  const startupTN = getShutdownTN(
    finalHeat,
    context.hotDogTargetNumberModifier +
      techOfficerHeatModifier(stateAfterDissipation),
  );
  const autoRestart = startupTN === 0;
  const startupRoll = canRollHeatStartup(stateAfterDissipation, startupTN)
    ? rollSkillCheck(
        context.diceRoller,
        hasPilotingAptitude(stateAfterDissipation.abilities),
      )
    : null;
  const startupSuccess = autoRestart
    ? true
    : (startupRoll?.total ?? 0) >= startupTN;

  return appendEvent(
    session,
    createStartupAttemptEvent(
      session.id,
      session.events.length,
      context.turn,
      GamePhase.Heat,
      context.unitId,
      startupTN,
      startupRoll?.total ?? 0,
      startupSuccess,
    ),
  );
}

function appendReactorShutdownPsr(
  session: IGameSession,
  context: HeatPhaseUnitContext,
): IGameSession {
  const psr = createShutdownPSR(context.unitId);
  return appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: context.turn,
      phase: GamePhase.Heat,
      unitId: context.unitId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: context.unit.piloting,
      reasonCode: psr.reasonCode,
    }),
  );
}

function appendShutdownCheckEvents(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  finalHeat: number,
): IGameSession {
  const unit = entryAt(session.currentState.units, context.unitId);
  const check = getHeatShutdownCheck(unit, finalHeat);
  if (check !== 'roll') {
    const shutdownSession = appendEvent(
      session,
      createShutdownCheckEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: context.turn,
        phase: GamePhase.Heat,
        unitId: context.unitId,
        heatLevel: finalHeat,
        targetNumber: Infinity,
        roll: 0,
        shutdownOccurred: true,
      }),
    );
    return check === 'automatic'
      ? appendReactorShutdownPsr(shutdownSession, context)
      : shutdownSession;
  }

  const shutdownTN = getShutdownTN(
    finalHeat,
    context.hotDogTargetNumberModifier + techOfficerHeatModifier(unit),
  );
  if (shutdownTN <= 0) {
    return session;
  }

  const shutdownRoll = context.diceRoller();
  const shutdownAvoided = shutdownRoll.total >= shutdownTN;
  const checkedSession = appendEvent(
    session,
    createShutdownCheckEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: context.turn,
      phase: GamePhase.Heat,
      unitId: context.unitId,
      heatLevel: finalHeat,
      targetNumber: shutdownTN,
      roll: shutdownRoll.total,
      shutdownOccurred: !shutdownAvoided,
    }),
  );

  return shutdownAvoided
    ? checkedSession
    : appendReactorShutdownPsr(checkedSession, context);
}

function firstExplosiveAmmoBin(
  ammoState: NonNullable<HeatPhaseUnitState['ammoState']>,
): IAmmoSlotState | undefined {
  return Object.values(ammoState).find(
    (bin) => bin.remainingRounds > 0 && bin.isExplosive,
  );
}

function appendHeatAmmoExplosionIfTriggered(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  finalHeat: number,
  maxTechHeatScale: boolean,
): IGameSession {
  const unit = entryAt(session.currentState.units, context.unitId);
  const ammoExplosionTN = getAmmoExplosionTN(
    finalHeat,
    context.hotDogTargetNumberModifier + techOfficerHeatModifier(unit),
    maxTechHeatScale,
  );
  if (ammoExplosionTN <= 0) {
    return session;
  }

  const unitAmmoState = unit.ammoState;
  if (!unitAmmoState) {
    return session;
  }

  const explosiveBin = firstExplosiveAmmoBin(unitAmmoState);
  if (!explosiveBin) {
    return session;
  }

  const ammoRoll = context.diceRoller();
  if (ammoRoll.total >= ammoExplosionTN) {
    return session;
  }

  return appendAmmoBinExplosionEvents({
    session,
    unitId: context.unitId,
    bin: explosiveBin,
    source: 'HeatInduced',
    phase: GamePhase.Heat,
    d6Roller: createD6RollerFromDiceRoller(context.diceRoller),
  });
}

function maxTechPilotHeatDamage(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  finalHeat: number,
): number {
  if (
    !hasSPA(
      entryAt(session.currentState.units, context.unitId).abilities ??
        context.unit.abilities ??
        [],
      'artificial_pain_shunt',
    )
  ) {
    const maxTechAvoidTN = getMaxTechPilotHeatDamageAvoidTN(
      finalHeat,
      context.hotDogTargetNumberModifier,
    );
    if (maxTechAvoidTN > 0) {
      const maxTechRoll = context.diceRoller();
      return maxTechRoll.total < maxTechAvoidTN ? 1 : 0;
    }
  }

  return 0;
}

function appendPilotHeatDamageIfNeeded(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  finalHeat: number,
  maxTechHeatScale: boolean,
): IGameSession {
  const lifeSupportHits = context.unitState.componentDamage?.lifeSupport ?? 0;
  const defaultPilotDamage = getPilotHeatDamage(
    lifeSupportHeat(context.unitState, finalHeat),
    lifeSupportHits,
  );
  const pilotDamage =
    defaultPilotDamage > 0 || !maxTechHeatScale
      ? defaultPilotDamage
      : maxTechPilotHeatDamage(session, context, finalHeat);

  if (pilotDamage <= 0) {
    return session;
  }

  const currentUnitState = entryAt(session.currentState.units, context.unitId);
  const totalWounds = currentUnitState.pilotWounds + pilotDamage;
  const d6Roller = () => itemAt(context.diceRoller().dice, 0);
  const consciousnessCheck = resolvePilotConsciousnessCheck(
    totalWounds,
    pilotDamage,
    currentUnitState.abilities ?? context.unit.abilities ?? [],
    d6Roller,
    currentUnitState.pilotToughness,
    {
      edgePointsRemaining: currentUnitState.edgePointsRemaining,
      turn: context.turn,
      unitId: context.unitId,
      pilotConscious: currentUnitState.pilotConscious,
      crew: crewRoster(currentUnitState),
    },
  );
  const consciousnessPassed =
    currentUnitState.pilotConscious &&
    (consciousnessCheck.conscious ?? true) &&
    totalWounds < PILOT_DEATH_WOUND_THRESHOLD;
  const edgeOutcome = {
    edgePointsRemaining: consciousnessCheck.edgePointsRemaining,
    edgeTrigger: consciousnessCheck.edgeTrigger,
    edgeSuperseded: consciousnessCheck.edgeSuperseded,
    knockedOutRoles: consciousnessCheck.knockedOutRoles,
    edgeReroll: consciousnessCheck.edgeReroll,
  };

  return appendEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      context.turn,
      GamePhase.Heat,
      context.unitId,
      pilotDamage,
      totalWounds,
      'heat',
      currentUnitState.pilotConscious,
      consciousnessPassed,
      edgeOutcome,
    ),
  );
}

function appendMaxTechHeatCriticalsIfNeeded(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  heatCriticalContext: HeatCriticalContext,
  finalHeat: number,
): IGameSession {
  if (!heatCriticalContext.enabled) {
    return session;
  }

  const currentUnitState = entryAt(session.currentState.units, context.unitId);
  const heatCriticalResult = resolveMaxTechHeatCriticalDamage({
    unitId: context.unitId,
    heat: finalHeat,
    manifest: heatCriticalContext.getOrSeedCriticalManifest(context.unitId),
    componentDamage:
      currentUnitState.componentDamage ?? buildDefaultComponentDamageState(),
    d6Roller: heatCriticalContext.heatCriticalD6Roller,
    locationIndexRoller: heatCriticalContext.maxTechCriticalLocationRoller,
    targetNumberModifier: context.hotDogTargetNumberModifier,
  });
  context.options?.criticalManifestsByUnit?.set(
    context.unitId,
    heatCriticalResult.updatedManifest,
  );

  return heatCriticalResult.applied
    ? emitHeatCriticalEvents(
        session,
        heatCriticalResult.events,
        context.turn,
        context.unitId,
      )
    : session;
}

export function resolveHeatForUnit(
  session: IGameSession,
  context: HeatPhaseUnitContext,
  turnEvents: readonly IGameEvent[],
  heatCriticalContext: HeatCriticalContext,
): IGameSession {
  let currentSession = appendHeatSourcesAndDissipation(
    session,
    context,
    turnEvents,
  );

  const finalHeat = entryAt(
    currentSession.currentState.units,
    context.unitId,
  ).heat;
  const action = getHeatStartupShutdownAction(
    entryAt(currentSession.currentState.units, context.unitId),
    finalHeat,
  );
  if (action === 'startup') {
    currentSession = appendStartupAttemptIfEligible(
      currentSession,
      context,
      finalHeat,
    );
  } else if (action === 'shutdown-check') {
    currentSession = appendShutdownCheckEvents(
      currentSession,
      context,
      finalHeat,
    );
  }
  currentSession = appendHeatAmmoExplosionIfTriggered(
    currentSession,
    context,
    finalHeat,
    heatCriticalContext.enabled,
  );
  currentSession = appendPilotHeatDamageIfNeeded(
    currentSession,
    context,
    finalHeat,
    heatCriticalContext.enabled,
  );

  return appendMaxTechHeatCriticalsIfNeeded(
    currentSession,
    context,
    heatCriticalContext,
    finalHeat,
  );
}
