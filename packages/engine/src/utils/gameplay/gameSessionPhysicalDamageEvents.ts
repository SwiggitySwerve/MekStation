import type {
  IHexGrid,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import type { IHitLocationEdgeSpend } from '@/types/gameplay/GameSessionAttackEvents';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  CombatLocation,
  FiringArc,
  GamePhase,
  IGameSession,
} from '@/types/gameplay';

import {
  phaseDamageField,
  resolveDamage as resolveDamagePipeline,
  resolveInternalDamage,
} from './damage';
import { SPIKES_BROKEN } from './damage/spikeBreakage';
import { type D6Roller } from './diceTypes';
import { createDamageAppliedEvent } from './gameEvents';
import { appendDumpingAmmoExplosions } from './gameSessionAttackResolution.ammoExplosions';
import { emitPilotAndDestructionEvents } from './gameSessionAttackResolution.damageEvents';
import {
  buildDamageStateFromUnit,
  emitCriticalEvents,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';
import {
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from './nativeAttackHitEvents';
import {
  chargeAttackerHitArc,
  determineDfaAttackerLegLocation,
  rollMeleeHitLocation,
  type IPhysicalAttackResult,
  splitPhysicalDamageIntoClusters,
} from './physicalAttacks';
import {
  LANCE_PIERCE_CRITICAL_MODIFIER,
  LANCE_PIERCE_DAMAGE,
  rollLancePierce,
} from './physicalAttacks/lancePenetration';
import { rollRetractableBladeBreak } from './physicalAttacks/retractableBlade';
import { hasWorkingSpikes, spikedBlow } from './physicalAttacks/spikes';
import { getWeakLegsCriticalLocations } from './quirkModifiers';

type SessionUnitState = IGameSession['currentState']['units'][string];

type PhysicalDamageResult = ReturnType<typeof resolveDamagePipeline>;

interface IAppendDamageAppliedEventsOptions<Log extends ICombatLog> {
  readonly session: Log;
  readonly turn: number;
  readonly unitId: string;
  readonly damageResult: PhysicalDamageResult;
  /** Version 4 only: attacker credited on critical preludes. */
  readonly sourceUnitId: string;
  /** Version 4 only: injected roller for the critical determinations. */
  readonly d6Roller: D6Roller;
  readonly criticalHitModifier?: number;
  /** An Edge reroll that moved the damage here. */
  readonly edge?: IHitLocationEdgeSpend;
  /**
   * Set for damage that is not a melee hit, such as a mine: events carry this
   * phase, and head hits, criticals and destruction are resolved in every
   * battle, because no older producer recorded this damage without them.
   */
  readonly phase?: GamePhase;
}

interface IAppendPhysicalAttackDamageEventsOptions {
  readonly session: IGameSession;
  readonly turn: number;
  readonly payload: IPhysicalAttackDeclaredPayload;
  readonly result: IPhysicalAttackResult;
  readonly attackerState: SessionUnitState;
  readonly targetState: SessionUnitState;
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
}

/**
 * Damage of one melee hit, with its head-hit and neural-feedback rolls taken
 * from the battle dice. Critical hits are left to `appendPhysicalLocationDamage`,
 * so no critical is rolled that no event records: version 4 (`sequencedTurns`)
 * determines them there, and producers 1-3 never recorded any.
 *
 * The hit is an impact unless the caller says otherwise with `null`.
 */
export function resolvePhysicalLocationDamage(
  session: ICombatLog,
  unitState: SessionUnitState,
  location: CombatLocation,
  damage: number,
  d6Roller: D6Roller,
  hitKind: 'physical' | null = 'physical',
): PhysicalDamageResult {
  return resolveDamagePipeline(
    {
      ...buildDamageStateFromUnit(unitState),
      turn: session.currentState.turn,
    },
    location,
    damage,
    d6Roller,
    { rollCriticalHits: false, hitKind: hitKind ?? undefined },
  );
}

function criticalCheckLocations(
  damageResult: PhysicalDamageResult,
): readonly CombatLocation[] {
  return damageResult.result.locationDamages
    .filter((damage) => damage.structureDamage > 0 && !damage.destroyed)
    .map((damage) => damage.location as CombatLocation);
}

export function appendPhysicalLocationDamage<Log extends ICombatLog>(
  options: IAppendDamageAppliedEventsOptions<Log>,
): Log {
  let currentSession = options.session;
  const sequenced =
    currentSession.currentState.sequencedTurns === true ||
    options.phase !== undefined;
  const phase = options.phase ?? GamePhase.PhysicalAttack;

  for (const [
    index,
    locationDamage,
  ] of options.damageResult.result.locationDamages.entries()) {
    currentSession = appendEvent(
      currentSession,
      createDamageAppliedEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn: options.turn,
        unitId: options.unitId,
        ...(sequenced ? { phase } : {}),
        location: locationDamage.location,
        damage: locationDamage.damage,
        ...phaseDamageField(locationDamage),
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
        ...(index === 0 ? { edge: options.edge } : {}),
      }),
    );
  }

  // After the blow's damage events, which carry the armor it left.
  currentSession = appendDumpingAmmoExplosions({
    session: currentSession,
    unitId: options.unitId,
    locations: options.damageResult.result.locationDamages.map(
      (damage) => damage.location,
    ),
    phase,
    d6Roller: options.d6Roller,
  });

  // Spikes that broke are recorded in every battle: the damage that broke
  // them is new to it.
  if (!sequenced) {
    return emitCriticalEvents(
      currentSession,
      (options.damageResult.criticalEvents ?? []).filter(
        (event) =>
          event.type === 'critical_hit_resolved' &&
          event.payload.effect === SPIKES_BROKEN,
      ),
      options.turn,
      options.unitId,
      { phase },
    );
  }

  // Engine slots that went with a side torso.
  currentSession = emitCriticalEvents(
    currentSession,
    options.damageResult.criticalEvents ?? [],
    options.turn,
    options.unitId,
    {
      phase,
      sourceUnitId: options.sourceUnitId,
      emitCriticalHitPrelude: true,
    },
  );

  // Events follow dice order: head-hit and VDNI consciousness rolls happen
  // inside resolveDamage, then each internal-structure breach gets one normal
  // critical determination from the physical critical owner.
  currentSession = emitPilotAndDestructionEvents({
    session: currentSession,
    turn: options.turn,
    targetId: options.unitId,
    phase,
    damageResult: options.damageResult,
  });
  return appendPhysicalCriticalChecks(currentSession, {
    unitId: options.unitId,
    sourceUnitId: options.sourceUnitId,
    d6Roller: options.d6Roller,
    locations: criticalCheckLocations(options.damageResult),
    criticalHitModifier: options.criticalHitModifier,
    phase,
  });
}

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
    if (units[unitId].destroyed) break;
    const events = resolveNativeMeleeHitEvents({
      gameId: currentSession.id,
      turn: options.turn,
      history: currentSession.events,
      roster: currentSession.units,
      attackerId: options.payload.attackerId,
      attackerPosition: units[options.payload.attackerId]?.position,
      targetState: units[unitId],
      damage,
      hitArc,
      d6Roller: options.d6Roller,
      grid: options.grid,
      lance: options.payload.attackType === 'lance',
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

  const usesClusters =
    payload.attackType === 'charge' || payload.attackType === 'dfa';
  const clusters: readonly number[] = usesClusters
    ? splitPhysicalDamageIntoClusters(result.targetDamage)
    : [result.targetDamage];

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
              defender: currentSession.currentState.units[payload.targetId],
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
      unitId: payload.targetId,
      sourceUnitId: payload.attackerId,
      d6Roller: options.d6Roller,
      edge,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        withEdgeSpent(
          currentSession.currentState.units[payload.targetId],
          edge,
        ),
        location,
        spiked.damage,
        options.d6Roller,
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
  const target = session.currentState.units[payload.targetId];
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
      { ...buildDamageStateFromUnit(target), turn: session.currentState.turn },
      location,
      LANCE_PIERCE_DAMAGE,
      d6Roller,
      { rollCriticalHits: false },
    ),
  });
}

/**
 * What the spikes of `wearerId` do before a blow reaches it: damage to the
 * other unit, and the damage left over. The charger wears them too when its
 * own charge damage lands.
 */
function appendSpikeRetaliation(
  options: IAppendPhysicalAttackDamageEventsOptions,
  wearerId: string,
  location: CombatLocation,
  damage: number,
): { readonly session: IGameSession; readonly damage: number } {
  const { payload } = options;
  const strikerId =
    wearerId === payload.targetId ? payload.attackerId : payload.targetId;
  const { units } = options.session.currentState;
  const blow = spikedBlow({
    attackType: payload.attackType,
    wearer: units[wearerId]?.criticalSlotManifest,
    location,
    damage,
    striker: units[strikerId]?.criticalSlotManifest,
    limb: payload.limb,
  });
  let { session } = options;
  for (const hurt of blow.retaliation) {
    session = appendPhysicalLocationDamage({
      session,
      turn: options.turn,
      unitId: strikerId,
      sourceUnitId: wearerId,
      d6Roller: options.d6Roller,
      damageResult: resolvePhysicalLocationDamage(
        session,
        session.currentState.units[strikerId],
        hurt.location,
        hurt.damage,
        options.d6Roller,
      ),
    });
  }
  return { session, damage: blow.damage };
}

/** A push does no damage, but the spikes it lands on still hurt the arms. */
function appendPushSpikeEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result, session } = options;
  const target = session.currentState.units[payload.targetId];
  if (
    !result.hit ||
    payload.attackType !== 'push' ||
    !hasWorkingSpikes(target?.criticalSlotManifest)
  ) {
    return session;
  }
  const { location } = rollMeleeHitLocation('punch', {
    defender: target,
    turn: options.turn,
    d6Roller: options.d6Roller,
    arc: result.hitArc,
  });
  return appendSpikeRetaliation(options, payload.targetId, location, 0).session;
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
  const native = appendNativeMeleeDamage(
    options,
    payload.attackerId,
    attackerClusters,
    arc,
  );
  if (native) return native;
  for (const clusterDamage of attackerClusters) {
    let attacker = currentSession.currentState.units[payload.attackerId];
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
      payload.attackerId,
      location,
      clusterDamage,
    );
    currentSession = spiked.session;
    attacker = currentSession.currentState.units[payload.attackerId];
    currentSession = appendPhysicalLocationDamage({
      session: currentSession,
      turn: options.turn,
      unitId: payload.attackerId,
      sourceUnitId: payload.attackerId,
      d6Roller: options.d6Roller,
      edge,
      damageResult: resolvePhysicalLocationDamage(
        currentSession,
        withEdgeSpent(attacker, edge),
        location,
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

function appendBladeBreakEvents(
  options: IAppendPhysicalAttackDamageEventsOptions,
): IGameSession {
  const { payload, result, session, turn } = options;
  const unit = session.currentState.units[payload.attackerId];
  const broken = rollRetractableBladeBreak({
    attackType: payload.attackType,
    hit: result.hit,
    unitId: payload.attackerId,
    manifest: unit?.criticalSlotManifest,
    limb: payload.limb,
    d6Roller: options.d6Roller,
  });
  if (!broken) return session;
  return emitCriticalEvents(session, [broken], turn, payload.attackerId, {
    phase: GamePhase.PhysicalAttack,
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
