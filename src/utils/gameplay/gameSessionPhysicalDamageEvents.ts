import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import { CombatLocation, IGameSession } from '@/types/gameplay';

import { resolveDamage as resolveDamagePipeline } from './damage';
import { type D6Roller } from './diceTypes';
import { createDamageAppliedEvent } from './gameEvents';
import { buildDamageStateFromUnit } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import {
  chargeAttackerHitArc,
  determineDfaAttackerLegLocation,
  determinePhysicalHitLocation,
  type IPhysicalAttackResult,
  splitPhysicalDamageIntoClusters,
} from './physicalAttacks';
import { getWeakLegsCriticalLocations } from './quirkModifiers';

type SessionUnitState = IGameSession['currentState']['units'][string];

interface IAppendDamageAppliedEventsOptions {
  readonly session: IGameSession;
  readonly turn: number;
  readonly unitId: string;
  readonly damageResult: ReturnType<typeof resolveDamagePipeline>;
}

interface IAppendPhysicalAttackDamageEventsOptions {
  readonly session: IGameSession;
  readonly turn: number;
  readonly payload: IPhysicalAttackDeclaredPayload;
  readonly result: IPhysicalAttackResult;
  readonly attackerState: SessionUnitState;
  readonly targetState: SessionUnitState;
  readonly d6Roller: D6Roller;
}

function appendDamageAppliedEvents(
  options: IAppendDamageAppliedEventsOptions,
): IGameSession {
  let currentSession = options.session;

  for (const locationDamage of options.damageResult.result.locationDamages) {
    currentSession = appendEvent(
      currentSession,
      createDamageAppliedEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn: options.turn,
        unitId: options.unitId,
        location: locationDamage.location,
        damage: locationDamage.damage,
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
      }),
    );
  }

  return currentSession;
}

function appendTargetPhysicalDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result, targetState } = options;
  if (!result.hit || result.targetDamage <= 0 || !result.hitLocation) {
    return options.session;
  }

  const usesClusters =
    payload.attackType === 'charge' || payload.attackType === 'dfa';
  const clusters: readonly number[] = usesClusters
    ? splitPhysicalDamageIntoClusters(result.targetDamage)
    : [result.targetDamage];

  let currentSession = options.session;
  for (const [clusterIndex, clusterDamage] of clusters.entries()) {
    const clusterHitLocation =
      clusterIndex === 0
        ? result.hitLocation
        : determinePhysicalHitLocation(
            result.hitTable ??
              (payload.attackType === 'kick' ? 'kick' : 'punch'),
            options.d6Roller,
            {
              isTripod: targetState.isTripod,
              isQuad: targetState.isQuad,
              arc: result.hitArc,
            },
          );

    currentSession = appendDamageAppliedEvents({
      session: currentSession,
      turn: options.turn,
      unitId: payload.targetId,
      damageResult: resolveDamagePipeline(
        buildDamageStateFromUnit(
          currentSession.currentState.units[payload.targetId],
        ),
        clusterHitLocation as CombatLocation,
        clusterDamage,
      ),
    });
  }

  return currentSession;
}

function appendBrushOffAttackerDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result } = options;
  if (
    result.hit ||
    payload.attackType !== 'brush-off' ||
    result.attackerDamage <= 0 ||
    !result.hitLocation
  ) {
    return options.session;
  }

  return appendDamageAppliedEvents({
    session: options.session,
    turn: options.turn,
    unitId: payload.attackerId,
    damageResult: resolveDamagePipeline(
      buildDamageStateFromUnit(options.attackerState),
      result.hitLocation,
      result.attackerDamage,
    ),
  });
}

function appendDfaAttackerLegDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result } = options;
  if (
    !result.hit ||
    payload.attackType !== 'dfa' ||
    result.attackerDamage <= 0
  ) {
    return options.session;
  }

  let currentSession = options.session;
  const legClusters = splitPhysicalDamageIntoClusters(result.attackerDamage);

  legClusters.forEach((clusterDamage) => {
    const leg = determineDfaAttackerLegLocation(options.d6Roller, {
      isTripod: options.attackerState.isTripod,
      isQuad: options.attackerState.isQuad,
    });

    currentSession = appendDamageAppliedEvents({
      session: currentSession,
      turn: options.turn,
      unitId: payload.attackerId,
      damageResult: resolveDamagePipeline(
        buildDamageStateFromUnit(
          currentSession.currentState.units[payload.attackerId],
        ),
        leg,
        clusterDamage,
      ),
    });
  });

  return currentSession;
}

function appendChargeAttackerDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result } = options;
  if (
    !result.hit ||
    payload.attackType !== 'charge' ||
    result.attackerDamage <= 0
  ) {
    return options.session;
  }

  let currentSession = options.session;
  const attackerClusters = splitPhysicalDamageIntoClusters(
    result.attackerDamage,
  );
  const arc = chargeAttackerHitArc(options.attackerState, options.targetState);
  for (const clusterDamage of attackerClusters) {
    currentSession = appendDamageAppliedEvents({
      session: currentSession,
      turn: options.turn,
      unitId: payload.attackerId,
      damageResult: resolveDamagePipeline(
        buildDamageStateFromUnit(
          currentSession.currentState.units[payload.attackerId],
        ),
        determinePhysicalHitLocation(
          result.hitTable ?? 'punch',
          options.d6Roller,
          {
            arc,
            isTripod: options.attackerState.isTripod,
            isQuad: options.attackerState.isQuad,
          },
        ) as CombatLocation,
        clusterDamage,
      ),
    });
  }

  return currentSession;
}

export function appendPhysicalAttackDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  let currentSession = appendTargetPhysicalDamageEvents(options);
  currentSession = appendWeakLegsChecks(
    { ...options, session: currentSession },
    'target',
  );
  currentSession = appendBrushOffAttackerDamageEvents({
    ...options,
    session: currentSession,
  });
  currentSession = appendDfaAttackerLegDamageEvents({
    ...options,
    session: currentSession,
  });
  currentSession = appendWeakLegsChecks(
    { ...options, session: currentSession },
    'attacker',
  );
  return appendChargeAttackerDamageEvents({
    ...options,
    session: currentSession,
  });
}

function appendWeakLegsChecks(
  options: IAppendPhysicalAttackDamageEventsOptions,
  role: 'attacker' | 'target',
): IGameSession {
  const unitId =
    role === 'target' ? options.payload.targetId : options.payload.attackerId;
  const unit = options.session.currentState.units[unitId];
  return appendPhysicalCriticalChecks(options.session, {
    unitId,
    sourceUnitId: options.payload.attackerId,
    d6Roller: options.d6Roller,
    locations: getWeakLegsCriticalLocations(unit?.unitQuirks, {
      attackType: options.payload.attackType,
      hit: options.result.hit,
      hitLocation: options.result.hitLocation,
      role,
      isQuad: unit?.isQuad,
      unitType: unit?.unitType,
    }),
  });
}
