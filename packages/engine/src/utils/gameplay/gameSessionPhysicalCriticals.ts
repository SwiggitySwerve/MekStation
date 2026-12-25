import type { CombatLocation, IGameEvent } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GamePhase } from '@/types/gameplay';

import type { ICriticalResolutionResult } from './criticalHitResolution';
import type { D6Roller } from './diceTypes';

import { buildDefaultComponentDamageState } from './componentDamage';
import { resolveCriticalHits } from './criticalHitResolution';
import { lostThisPhase } from './criticalHitResolution/phaseLosses';
import {
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
} from './gameEvents';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { criticalSlotsNow } from './weaponExplosion';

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
    /** The armor struck, where that is a torso's rear. */
    readonly struckLocation?: CombatLocation;
    /** Critical hits done; rolled for when left out. */
    readonly hits?: number;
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
      options.hits,
      {
        optionalRules: current.config.optionalRules,
        pilotAbilities: unit.abilities,
        edgePointsRemaining: unit.edgePointsRemaining,
        armor: unit.armor,
        destroyedLocations: unit.destroyedLocations,
        lostThisPhase: lostThisPhase(
          current.events,
          options.unitId,
          current.currentState.turn,
          phase,
        ),
        turn: current.currentState.turn,
        unitId: options.unitId,
        criticalHitModifier: options.criticalHitModifier,
        target: unit,
        struckLocation: options.struckLocation,
        gyroType: unit.gyroType,
        crewSeats: unit.crewSeats,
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
