import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';

import {
  type CombatLocation,
  FiringArc,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { LEG_ATTACK_HARDENED_CRIT_MODIFIER } from './battlearmor/legAttackResolver';
import { humanTroCriticalModifier } from './criticalHitResolution/humanTro';
import { resolveInternalDamage } from './damage';
import { specialArmorFor } from './damage/specialArmor';
import { buildDamageStateFromUnit } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import {
  appendBladeBreakEvents,
  appendPushSpikeEvents,
  appendSpikeRetaliation,
  type IAppendPhysicalAttackDamageEventsOptions,
} from './gameSessionPhysicalGear';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
  shelteredPhysicalBlows,
} from './gameSessionPhysicalLocationDamage';
import { weaponPhase } from './gameSessionPhysicalSupport';
import {
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from './nativeAttackHitEvents';
import {
  chargeAttackerHitArc,
  determineDfaAttackerLegLocation,
  rollMeleeHitLocation,
  splitPhysicalDamageIntoClusters,
} from './physicalAttacks';
import {
  LANCE_PIERCE_CRITICAL_MODIFIER,
  LANCE_PIERCE_DAMAGE,
  rollLancePierce,
} from './physicalAttacks/lancePenetration';
import { destroysVtolRotor } from './physicalAttacks/rotorStrike';
import { getWeakLegsCriticalLocations } from './quirkModifiers';
import { chargerHitLocation } from './shields';

type SessionUnitState = IGameSession['currentState']['units'][string];

/** The unit as its damage rolls see it, after a location's Edge reroll. */
export function withEdgeSpent(
  unit: SessionUnitState,
  edge: IHitLocationEdgeSpend | undefined,
): SessionUnitState {
  return edge
    ? { ...unit, edgePointsRemaining: edge.edgePointsRemaining }
    : unit;
}

/**
 * Damage in 5-point clusters, or one blow, to a unit that is not a 'Mech.
 * Returns undefined for a 'Mech, whose callers roll its own melee tables.
 */
function appendNativeMeleeDamage(
  options: IAppendPhysicalAttackDamageEventsOptions,
  unitId: string,
  clusters: readonly number[],
  hitArc: FiringArc,
): IGameSession | undefined {
  let currentSession = options.session;
  if (!hasNativeHitTable(currentSession.currentState.units[unitId]))
    return undefined;
  for (const damage of clusters) {
    const { units } = currentSession.currentState;
    const targetState = entryAt(units, unitId);
    if (targetState.destroyed) break;
    const events = resolveNativeMeleeHitEvents({
      gameId: currentSession.id,
      turn: options.turn,
      history: currentSession.events,
      roster: currentSession.units,
      attackerId: options.payload.attackerId,
      attackerPosition: units[options.payload.attackerId]?.position,
      targetState,
      damage,
      hitArc,
      d6Roller: options.d6Roller,
      grid: options.grid,
      lance: options.payload.attackType === 'lance',
      gas: options.payload.attackType === 'toxin-gas',
      destroysRotor:
        unitId === options.payload.targetId &&
        destroysVtolRotor(options.payload.attackType),
    });
    if (events) currentSession = events.reduce(appendEvent, currentSession);
  }
  return currentSession;
}

function appendTargetPhysicalDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result } = options;
  if (!result.hit || result.targetDamage <= 0) return options.session;

  const { session, clusters } = shelteredPhysicalBlows(
    options.session,
    options.grid,
    payload,
    result.targetDamage,
  );
  if (clusters.length === 0) return session;
  options = { ...options, session };

  const native = appendNativeMeleeDamage(
    options,
    payload.targetId,
    clusters,
    result.hitArc ?? FiringArc.Front,
  );
  if (native || !result.hitLocation) return native ?? options.session;

  let currentSession = options.session;
  for (const [clusterIndex, clusterDamage] of clusters.entries()) {
    const { location, edge } =
      clusterIndex === 0
        ? { location: result.hitLocation, edge: result.hitLocationEdge }
        : rollMeleeHitLocation(
            result.hitTable ??
              (payload.attackType === 'kick' ? 'kick' : 'punch'),
            {
              defender: entryAt(
                currentSession.currentState.units,
                payload.targetId,
              ),
              turn: options.turn,
              d6Roller: options.d6Roller,
              arc: result.hitArc,
            },
          );

    const spiked = appendSpikeRetaliation(
      { ...options, session: currentSession },
      payload.targetId,
      location,
      clusterDamage,
    );
    currentSession = spiked.session;

    currentSession = appendPhysicalLocationDamage({
      session: currentSession,
      turn: options.turn,
      phase: weaponPhase(currentSession),
      unitId: payload.targetId,
      sourceUnitId: payload.attackerId,
      d6Roller: options.d6Roller,
      edge,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        withEdgeSpent(
          entryAt(currentSession.currentState.units, payload.targetId),
          edge,
        ),
        location,
        spiked.damage,
        options.d6Roller,
        undefined,
        currentSession.currentState.units[payload.attackerId]?.position,
      ),
    });
  }

  return appendLancePierceEvents(
    { ...options, session: currentSession },
    result.hitLocation,
  );
}

function appendLancePierceEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
  location: CombatLocation,
): IGameSession {
  const { d6Roller, payload, session } = options;
  const target = entryAt(session.currentState.units, payload.targetId);
  if (!rollLancePierce(payload.attackType, target, location, d6Roller)) {
    return session;
  }
  return appendPhysicalLocationDamage({
    session,
    turn: options.turn,
    unitId: payload.targetId,
    sourceUnitId: payload.attackerId,
    d6Roller,
    criticalHitModifier: LANCE_PIERCE_CRITICAL_MODIFIER,
    damageResult: resolveInternalDamage(
      {
        ...buildDamageStateFromUnit(target, session.currentState.phase),
        turn: session.currentState.turn,
      },
      location,
      LANCE_PIERCE_DAMAGE,
      d6Roller,
      { rollCriticalHits: false },
    ),
  });
}

/** A missed brush-off or own flail or wrecking ball hits the attacker. */
function appendMissSelfDamageEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result } = options;
  if (result.hit || result.attackerDamage <= 0 || !result.hitLocation) {
    return options.session;
  }

  return appendPhysicalLocationDamage({
    session: options.session,
    turn: options.turn,
    unitId: payload.attackerId,
    sourceUnitId: payload.attackerId,
    d6Roller: options.d6Roller,
    edge: result.hitLocationEdge,
    damageResult: resolvePhysicalLocationDamage(
      options.session,
      withEdgeSpent(options.attackerState, result.hitLocationEdge),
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
        entryAt(currentSession.currentState.units, payload.attackerId),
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
  const { attackerId } = payload;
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
  const native = appendNativeMeleeDamage(
    options,
    attackerId,
    attackerClusters,
    arc,
  );
  if (native) return native;
  for (const clusterDamage of attackerClusters) {
    let attacker = entryAt(currentSession.currentState.units, attackerId);
    const { location, edge } = rollMeleeHitLocation(
      result.hitTable ?? 'punch',
      {
        defender: attacker,
        turn: options.turn,
        d6Roller: options.d6Roller,
        arc,
      },
    );
    const spiked = appendSpikeRetaliation(
      { ...options, session: currentSession },
      attackerId,
      location,
      clusterDamage,
    );
    currentSession = spiked.session;
    attacker = entryAt(currentSession.currentState.units, attackerId);
    currentSession = appendPhysicalLocationDamage({
      session: currentSession,
      turn: options.turn,
      unitId: attackerId,
      sourceUnitId: attackerId,
      d6Roller: options.d6Roller,
      edge,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        withEdgeSpent(attacker, edge),
        chargerHitLocation(attacker, location, currentSession.config),
        spiked.damage,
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
  currentSession = appendPushSpikeEvents({
    ...options,
    session: currentSession,
  });
  currentSession = appendBladeBreakEvents({
    ...options,
    session: currentSession,
  });
  currentSession = appendLegAttackCheck({
    ...options,
    session: currentSession,
  });
  currentSession = appendWeakLegsChecks(
    { ...options, session: currentSession },
    'target',
  );
  currentSession = appendMissSelfDamageEvents({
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

/**
 * A leg attack that hits rolls for criticals in the leg whatever its armor did
 * (LegAttackHandler.java:146-153). A leg the damage took off has none left.
 */
function appendLegAttackCheck(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result, session } = options;
  const { hitLocation } = result;
  if (payload.attackType !== 'leg-attack' || !result.hit || !hitLocation) {
    return session;
  }
  const { units } = session.currentState;
  const target = entryAt(units, payload.targetId);
  const attacker = units[payload.attackerId];
  if (target.destroyedLocations.includes(hitLocation)) return session;
  return appendPhysicalCriticalChecks(session, {
    unitId: payload.targetId,
    sourceUnitId: payload.attackerId,
    d6Roller: options.d6Roller,
    phase: weaponPhase(session),
    locations: [hitLocation],
    criticalHitModifier: legAttackCriticalModifier(
      attacker,
      target,
      hitLocation,
    ),
  });
}

/** What hardened armor and Human TRO add to a leg attack's critical roll. */
export function legAttackCriticalModifier(
  attacker: IUnitGameState | undefined,
  target: IUnitGameState,
  location: string,
): number {
  return (
    (specialArmorFor(target.armorTypeByLocation?.[location]) === 'hardened'
      ? LEG_ATTACK_HARDENED_CRIT_MODIFIER
      : 0) + humanTroCriticalModifier(attacker, target)
  );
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
