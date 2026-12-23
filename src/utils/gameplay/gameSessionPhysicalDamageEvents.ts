import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import { CombatLocation, GamePhase, IGameSession } from '@/types/gameplay';

import { resolveDamage as resolveDamagePipeline } from './damage';
import { type D6Roller } from './diceTypes';
import { createDamageAppliedEvent } from './gameEvents';
import { emitPilotAndDestructionEvents } from './gameSessionAttackResolution.damageEvents';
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

type PhysicalDamageResult = ReturnType<typeof resolveDamagePipeline>;

interface IAppendDamageAppliedEventsOptions {
  readonly session: IGameSession;
  readonly turn: number;
  readonly unitId: string;
  readonly damageResult: PhysicalDamageResult;
  /** Version 4 only: attacker credited on critical preludes. */
  readonly sourceUnitId: string;
  /** Version 4 only: injected roller for the critical determinations. */
  readonly d6Roller: D6Roller;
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

/**
 * Producers 1-3 keep their roller-free resolution unchanged. Version 4
 * (`sequencedTurns`) uses the injected roller but leaves critical
 * determinations to `appendPhysicalLocationDamage`, so `resolveDamage` never
 * rolls a critical trigger that no event records.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
export function resolvePhysicalLocationDamage(
  session: IGameSession,
  unitState: SessionUnitState,
  location: CombatLocation,
  damage: number,
  d6Roller: D6Roller,
): PhysicalDamageResult {
  const damageState = buildDamageStateFromUnit(unitState);
  if (!session.currentState.sequencedTurns) {
    return resolveDamagePipeline(damageState, location, damage);
  }
  return resolveDamagePipeline(
    { ...damageState, turn: session.currentState.turn },
    location,
    damage,
    d6Roller,
    { rollCriticalHits: false },
  );
}

function criticalCheckLocations(
  damageResult: PhysicalDamageResult,
): readonly CombatLocation[] {
  return damageResult.result.locationDamages
    .filter((damage) => damage.structureDamage > 0 && !damage.destroyed)
    .map((damage) => damage.location as CombatLocation);
}

export function appendPhysicalLocationDamage(
  options: IAppendDamageAppliedEventsOptions,
): IGameSession {
  let currentSession = options.session;
  const sequenced = currentSession.currentState.sequencedTurns === true;

  for (const locationDamage of options.damageResult.result.locationDamages) {
    currentSession = appendEvent(
      currentSession,
      createDamageAppliedEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn: options.turn,
        unitId: options.unitId,
        ...(sequenced ? { phase: GamePhase.PhysicalAttack } : {}),
        location: locationDamage.location,
        damage: locationDamage.damage,
        phaseDamage: locationDamage.phaseDamage,
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
      }),
    );
  }

  if (!sequenced) return currentSession;

  // Events follow dice order: head-hit and VDNI consciousness rolls happen
  // inside resolveDamage, then each internal-structure breach gets one normal
  // critical determination from the physical critical owner.
  currentSession = emitPilotAndDestructionEvents({
    session: currentSession,
    turn: options.turn,
    targetId: options.unitId,
    phase: GamePhase.PhysicalAttack,
    damageResult: options.damageResult,
    includeNeuralFeedback: true,
  });
  return appendPhysicalCriticalChecks(currentSession, {
    unitId: options.unitId,
    sourceUnitId: options.sourceUnitId,
    d6Roller: options.d6Roller,
    locations: criticalCheckLocations(options.damageResult),
  });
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

    currentSession = appendPhysicalLocationDamage({
      session: currentSession,
      turn: options.turn,
      unitId: payload.targetId,
      sourceUnitId: payload.attackerId,
      d6Roller: options.d6Roller,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        currentSession.currentState.units[payload.targetId],
        clusterHitLocation as CombatLocation,
        clusterDamage,
        options.d6Roller,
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

  return appendPhysicalLocationDamage({
    session: options.session,
    turn: options.turn,
    unitId: payload.attackerId,
    sourceUnitId: payload.attackerId,
    d6Roller: options.d6Roller,
    damageResult: resolvePhysicalLocationDamage(
      options.session,
      options.attackerState,
      result.hitLocation,
      result.attackerDamage,
      options.d6Roller,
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

    currentSession = appendPhysicalLocationDamage({
      session: currentSession,
      turn: options.turn,
      unitId: payload.attackerId,
      sourceUnitId: payload.attackerId,
      d6Roller: options.d6Roller,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        currentSession.currentState.units[payload.attackerId],
        leg,
        clusterDamage,
        options.d6Roller,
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
    currentSession = appendPhysicalLocationDamage({
      session: currentSession,
      turn: options.turn,
      unitId: payload.attackerId,
      sourceUnitId: payload.attackerId,
      d6Roller: options.d6Roller,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        currentSession.currentState.units[payload.attackerId],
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
        options.d6Roller,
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
