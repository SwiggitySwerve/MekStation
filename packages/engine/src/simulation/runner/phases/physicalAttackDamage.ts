import {
  CombatLocation,
  GamePhase,
  IGameEvent,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import {
  resolveCriticalHits,
  buildDefaultCriticalSlotManifest,
  type CriticalSlotManifest,
  type ICriticalResolutionResult,
} from '@/utils/gameplay/criticalHitResolution';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/gameSessionAttackResolutionHelpers';
import {
  physicalCriticalLocationEvents,
  retainPhysicalCriticalPayloads,
} from '@/utils/gameplay/gameSessionPhysicalCriticals';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  determineDfaAttackerLegLocation,
  determinePhysicalHitLocation,
} from '@/utils/gameplay/physicalAttacks';
import { applyPhysicalEquipmentCriticalEvents } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';

import { emitPhysicalCriticalEvents } from './physicalAttackCriticalEvents';
import {
  applyPhysicalAmmoExplosions,
  applyPhysicalDamage,
  getOrSeedPhysicalCriticalManifest,
} from './physicalAttackDamageApplication';
import { appendUnitDestroyedEvent } from './utils';
import { applyCriticalPSRTriggers } from './weaponAttackPsrTriggers';

export function applyPhysicalDamageClusters(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  clusters: readonly number[];
  hitTable: import('@/utils/gameplay/physicalAttacks/types').PhysicalHitTable;
  hitArc?: import('@/types/gameplay').FiringArc;
  d6Roller: () => number;
  optionalRules?: readonly string[];
  sourceUnitId?: string;
  firstHitLocation?: CombatLocation;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}): IGameState {
  let currentState = options.state;
  for (let i = 0; i < options.clusters.length; i++) {
    const hitLocation =
      i === 0 && options.firstHitLocation
        ? options.firstHitLocation
        : determinePhysicalHitLocation(options.hitTable, options.d6Roller, {
            isTripod: currentState.units[options.unitId]?.isTripod,
            isQuad: currentState.units[options.unitId]?.isQuad,
            arc: options.hitArc,
          });
    currentState = applyPhysicalDamage({
      state: currentState,
      events: options.events,
      gameId: options.gameId,
      unitId: options.unitId,
      hitLocation,
      damage: options.clusters[i],
      d6Roller: options.d6Roller,
      optionalRules: options.optionalRules,
      manifestsByUnit: options.manifestsByUnit,
      ...(options.sourceUnitId !== undefined
        ? { sourceUnitId: options.sourceUnitId }
        : {}),
    });
  }
  return currentState;
}

export function applyPhysicalCriticalHits(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  locations: readonly CombatLocation[];
  /** Omitted preserves existing forced-single callers; true rolls the table. */
  rollNumber?: boolean;
  d6Roller: () => number;
  optionalRules?: readonly string[];
  sourceUnitId?: string;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}): IGameState {
  let currentState = options.state;

  for (const location of options.locations) {
    const unitBefore = currentState.units[options.unitId];
    if (!unitBefore || unitBefore.destroyed) continue;

    const manifest = options.rollNumber
      ? (options.manifestsByUnit?.get(options.unitId) ??
        unitBefore.criticalSlotManifest ??
        buildDefaultCriticalSlotManifest())
      : getOrSeedPhysicalCriticalManifest(
          options.manifestsByUnit,
          options.unitId,
        );
    if (!manifest) continue;

    const criticalResult = resolveCriticalHits(
      options.unitId,
      location,
      manifest,
      unitBefore.componentDamage ?? buildDefaultComponentDamageState(),
      options.d6Roller,
      options.rollNumber ? undefined : 1,
      undefined,
      {
        optionalRules: options.optionalRules,
        pilotAbilities: unitBefore.abilities,
        edgePointsRemaining: unitBefore.edgePointsRemaining,
        turn: currentState.turn,
        unitId: options.unitId,
      },
    );

    options.manifestsByUnit?.set(
      options.unitId,
      criticalResult.updatedManifest,
    );

    const eventStart = options.events.length;
    emitPhysicalCriticalEvents({
      events: options.events,
      gameId: options.gameId,
      turn: currentState.turn,
      attackerId: options.sourceUnitId ?? options.unitId,
      targetId: options.unitId,
      critEvents: criticalResult.events,
      targetPilotingSkill: unitBefore.piloting,
    });
    if (options.rollNumber) {
      const resolvedEvents = retainPhysicalCriticalPayloads(
        options.events.slice(eventStart),
        criticalResult.events,
      );
      options.events.splice(
        eventStart,
        resolvedEvents.length,
        ...resolvedEvents,
      );
      options.events.push(
        ...physicalCriticalLocationEvents({
          gameId: options.gameId,
          sequence: options.events.length,
          turn: currentState.turn,
          unitId: options.unitId,
          location,
          result: criticalResult,
        }),
      );
      if (criticalResult.unitDestroyed && criticalResult.destructionCause) {
        options.events.push(
          createUnitDestroyedEvent(
            options.gameId,
            options.events.length,
            currentState.turn,
            GamePhase.PhysicalAttack,
            options.unitId,
            criticalResult.destructionCause,
          ),
        );
      }
      currentState = options.events
        .slice(eventStart)
        .reduce(applyEvent, currentState);
      currentState = explodeAmmunition(
        { ...options, state: currentState },
        criticalResult.events,
      );
      continue;
    }

    let unitAfterCritical: IUnitGameState = {
      ...unitBefore,
      componentDamage: criticalResult.updatedComponentDamage,
      ...(criticalResult.edgePointsRemaining !== undefined
        ? { edgePointsRemaining: criticalResult.edgePointsRemaining }
        : {}),
    };
    unitAfterCritical = applyPhysicalEquipmentCriticalEvents(
      unitAfterCritical,
      criticalResult.events,
    );

    currentState = {
      ...currentState,
      units: {
        ...currentState.units,
        [options.unitId]: unitAfterCritical,
      },
    };
    currentState = explodeAmmunition(
      {
        ...options,
        state: applyCriticalPSRTriggers(currentState, criticalResult.events),
      },
      criticalResult.events,
    );
  }

  return currentState;
}

/** Explode the ammunition these criticals hit, and report a unit it destroys. */
function explodeAmmunition(
  options: Omit<
    Parameters<typeof applyPhysicalAmmoExplosions>[0],
    'criticalEvents'
  >,
  criticalEvents: ICriticalResolutionResult['events'],
): IGameState {
  const { events, gameId, sourceUnitId, state, unitId } = options;
  const after = applyPhysicalAmmoExplosions({ ...options, criticalEvents });
  const unit = after.units[unitId];
  if (unit.destroyed && !state.units[unitId].destroyed) {
    appendUnitDestroyedEvent({
      events,
      gameId,
      turn: state.turn,
      phase: GamePhase.PhysicalAttack,
      unitId,
      cause: unit.destructionCause ?? 'ammo_explosion',
      actorId: sourceUnitId ?? unitId,
      ...(sourceUnitId !== undefined && sourceUnitId !== unitId
        ? { killerUnitId: sourceUnitId }
        : {}),
    });
  }
  return after;
}

export function applyDfaAttackerLegDamage(options: {
  state: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  clusters: readonly number[];
  d6Roller: () => number;
  optionalRules?: readonly string[];
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}): IGameState {
  const attacker = options.state.units[options.unitId];
  return options.clusters.reduce((nextState, clusterDamage) => {
    const leg = determineDfaAttackerLegLocation(options.d6Roller, {
      isTripod: attacker?.isTripod,
      isQuad: attacker?.isQuad,
    });
    return applyPhysicalDamage({
      state: nextState,
      events: options.events,
      gameId: options.gameId,
      unitId: options.unitId,
      hitLocation: leg,
      damage: clusterDamage,
      d6Roller: options.d6Roller,
      optionalRules: options.optionalRules,
      manifestsByUnit: options.manifestsByUnit,
    });
  }, options.state);
}
