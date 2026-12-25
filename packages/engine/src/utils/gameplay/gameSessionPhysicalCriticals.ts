import type {
  CombatLocation,
  IGameEvent,
  ICriticalHitResolvedPayload,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type {
  CriticalHitEvent,
  ICriticalResolutionResult,
} from './criticalHitResolution';
import type { D6Roller } from './diceTypes';

import { buildDefaultComponentDamageState } from './componentDamage';
import { resolveCriticalHits } from './criticalHitResolution';
import { normalizeLocation } from './criticalHitResolution/manifest';
import {
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
} from './gameEvents';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { criticalSlotsNow } from './weaponExplosion';

/** The normal-check adapter retains the critical owner's complete payload. */
export function retainPhysicalCriticalPayloads(
  events: readonly IGameEvent[],
  criticalEvents: readonly CriticalHitEvent[],
): IGameEvent[] {
  const remaining = criticalEvents.filter(
    (critical) => critical.type === 'critical_hit_resolved',
  );
  return events.map((event) => {
    if (event.type !== GameEventType.CriticalHitResolved) return event;
    const payload = event.payload as ICriticalHitResolvedPayload;
    const index = remaining.findIndex(
      (critical) =>
        critical.payload.unitId === payload.unitId &&
        normalizeLocation(critical.payload.location as CombatLocation) ===
          normalizeLocation(payload.location as CombatLocation) &&
        critical.payload.slotIndex === payload.slotIndex,
    );
    if (index < 0) return event;
    const source = itemAt(remaining.splice(index, 1), 0);
    return {
      ...event,
      payload: { ...source.payload, location: payload.location },
    };
  });
}

/** Translate the critical owner's limb/head flags to replayable location events. */
export function physicalCriticalLocationEvents(input: {
  readonly gameId: string;
  readonly sequence: number;
  readonly turn: number;
  readonly unitId: string;
  readonly location: CombatLocation;
  readonly phase?: GamePhase;
  readonly result: Pick<
    ICriticalResolutionResult,
    'locationBlownOff' | 'headDestroyed'
  >;
}): readonly IGameEvent[] {
  if (!input.result.locationBlownOff && !input.result.headDestroyed) return [];
  const context = {
    gameId: input.gameId,
    turn: input.turn,
    phase: input.phase ?? GamePhase.PhysicalAttack,
    unitId: input.unitId,
    location: input.location,
  };
  return [
    createDamageAppliedEvent({
      ...context,
      sequence: input.sequence,
      damage: 0,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
    createLocationDestroyedEvent({
      ...context,
      sequence: input.sequence + 1,
      // A blown-off arm or leg lies in the hex; a lost head is no club.
      ...(input.result.locationBlownOff && /_(arm|leg)$/.test(input.location)
        ? { blownOff: true as const }
        : {}),
    }),
  ];
}

/**
 * Apply extra normal determinations through the existing critical/event owners.
 * Ammunition explodes on a critical whatever caused it (MegaMek 48fcb2f64
 * TWGameManager.java:20947-20955, applyCriticalHit).
 */
export function appendPhysicalCriticalChecks<Log extends ICombatLog>(
  session: Log,
  options: {
    readonly unitId: string;
    readonly sourceUnitId: string;
    readonly locations: readonly CombatLocation[];
    readonly d6Roller: D6Roller;
    readonly criticalHitModifier?: number;
    /** The physical phase when left out. */
    readonly phase?: GamePhase;
  },
): Log {
  const phase = options.phase ?? GamePhase.PhysicalAttack;
  let current = session;
  for (const location of options.locations) {
    const unit = current.currentState.units[options.unitId];
    if (!unit || unit.destroyed) break;
    const result = resolveCriticalHits(
      options.unitId,
      location,
      criticalSlotsNow(unit),
      unit.componentDamage ?? buildDefaultComponentDamageState(),
      options.d6Roller,
      undefined,
      undefined,
      {
        optionalRules: current.config.optionalRules,
        pilotAbilities: unit.abilities,
        edgePointsRemaining: unit.edgePointsRemaining,
        turn: current.currentState.turn,
        unitId: options.unitId,
        criticalHitModifier: options.criticalHitModifier,
      },
    );
    current = emitCriticalEvents(
      current,
      result.events,
      current.currentState.turn,
      options.unitId,
      {
        phase,
        sourceUnitId: options.sourceUnitId,
        emitCriticalHitPrelude: true,
      },
    );
    current = physicalCriticalLocationEvents({
      gameId: current.id,
      sequence: current.events.length,
      turn: current.currentState.turn,
      unitId: options.unitId,
      location,
      phase,
      result,
    }).reduce(appendEvent, current);
    current = appendCritInducedAmmoExplosionEvents({
      session: current,
      criticalEvents: result.events,
      targetId: options.unitId,
      d6Roller: options.d6Roller,
      phase,
    });
  }
  return current;
}
