import type { IUnitDestroyedPayload } from '@/types/gameplay/GameSessionInterfaces';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  type CombatLocation,
  type CombatLocationValues,
  FiringArc,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameSession,
  type IHexCoordinate,
  type IUnitGameState,
} from '@/types/gameplay';

import type { CriticalHitEvent } from './criticalHitResolution';
import type { IUnitDamageState } from './damage';
import type { ICreateUnitDestroyedEventInput } from './gameEvents/status';

import { buildDefaultComponentDamageState } from './componentDamage';
import { normalizeLocation } from './criticalHitResolution/manifest';
import { cowlArmorAgainst } from './damage/cowl';
import {
  createComponentDestroyedEvent,
  createCriticalHitEvent,
  createCriticalHitResolvedEvent,
  createPilotHitEvent,
  createPSRTriggeredEvent,
  createUnitDestroyedEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { shieldFacts } from './shields';
import { criticalSlotsNow } from './weaponExplosion';

export function firingArcToString(
  arc: FiringArc,
): 'front' | 'rear' | 'left' | 'right' {
  switch (arc) {
    case FiringArc.Front:
      return 'front';
    case FiringArc.Rear:
      return 'rear';
    case FiringArc.Left:
      return 'left';
    case FiringArc.Right:
      return 'right';
    default:
      return 'front';
  }
}

export function emitCriticalEvents<Log extends ICombatLog>(
  session: Log,
  events: readonly CriticalHitEvent[],
  turn: number,
  unitId: string,
  options?: {
    readonly phase?: GamePhase;
    readonly sourceUnitId?: string;
    readonly emitCriticalHitPrelude?: boolean;
  },
): Log {
  let currentSession = session;
  const phase = options?.phase ?? GamePhase.WeaponAttack;

  for (const event of events) {
    if (event.type === 'critical_hit_resolved') {
      // A rear torso hit names the rear arc, but its criticals are in the
      // torso's slots: MegaMek marks rear on the hit, not on the location
      // (48fcb2f64 HitData.java:64). The log names the slot that was hit.
      const payload = {
        ...event.payload,
        location: normalizeLocation(event.payload.location as CombatLocation),
      };
      if (options?.emitCriticalHitPrelude === true) {
        currentSession = appendEvent(
          currentSession,
          createCriticalHitEvent(
            currentSession.id,
            currentSession.events.length,
            turn,
            phase,
            payload.unitId,
            payload.location,
            options.sourceUnitId ?? payload.unitId,
            payload.componentType,
            1,
          ),
        );
      }
      currentSession = appendEvent(
        currentSession,
        createCriticalHitResolvedEvent(
          currentSession.id,
          currentSession.events.length,
          turn,
          phase,
          payload.unitId,
          payload.location,
          payload.slotIndex,
          payload.componentType,
          payload.componentName,
          payload.effect,
          payload.destroyed,
          payload.ammoBinId,
          payload.edgePointsRemaining,
          payload.weaponId,
          {
            ...(payload.missing !== undefined
              ? { missing: payload.missing }
              : {}),
            ...(payload.breached !== undefined
              ? { breached: payload.breached }
              : {}),
            ...(payload.hotLoaded !== undefined
              ? { hotLoaded: payload.hotLoaded }
              : {}),
            ...(payload.linkedCriticalWeaponId !== undefined
              ? { linkedCriticalWeaponId: payload.linkedCriticalWeaponId }
              : {}),
            ...(payload.linkedCriticalWeaponName !== undefined
              ? { linkedCriticalWeaponName: payload.linkedCriticalWeaponName }
              : {}),
            ...(payload.explosionDamage !== undefined
              ? { explosionDamage: payload.explosionDamage }
              : {}),
          },
        ),
      );
      // Per `integrate-damage-pipeline` task 8 + 0.5.4: when a
      // `CriticalHitResolved` flags the component as destroyed, also
      // emit a `ComponentDestroyed` event so UI + replay consumers
      // can render the slot-specific destruction without re-parsing
      // the `effect` string.
      if (payload.destroyed) {
        const componentSequence = currentSession.events.length;
        currentSession = appendEvent(
          currentSession,
          createComponentDestroyedEvent(
            currentSession.id,
            componentSequence,
            turn,
            payload.unitId,
            payload.location,
            payload.componentType,
            payload.slotIndex,
            payload.componentName,
            phase,
            payload.ammoBinId,
          ),
        );
      }
      continue;
    }

    if (event.type === 'psr_triggered') {
      const payload = event.payload;
      // Per `denormalize-event-envelope-and-close-emission-contract-gaps`
      // (piloting-skill-rolls delta — PSRTriggered Carries Base Skill):
      // pass the unit's base piloting skill so consumers can render the
      // full PSR target-number arithmetic.
      const psrUnit = currentSession.units?.find(
        (u) => u.id === payload.unitId,
      );
      currentSession = appendEvent(
        currentSession,
        createPSRTriggeredEvent({
          gameId: currentSession.id,
          sequence: currentSession.events.length,
          turn,
          phase,
          unitId: payload.unitId,
          reason: payload.reason,
          additionalModifier: payload.additionalModifier,
          triggerSource: payload.triggerSource,
          basePilotingSkill: psrUnit?.piloting,
          reasonCode: payload.reasonCode,
        }),
      );
      continue;
    }

    if (event.type === 'unit_destroyed') {
      const payload = event.payload;
      currentSession = appendUnitDestroyedEvent(currentSession, {
        turn,
        phase,
        unitId,
        cause: payload.cause as IUnitDestroyedPayload['cause'],
      });
      continue;
    }

    if (event.type === 'pilot_hit') {
      const payload = event.payload;
      if (currentSession.currentState.units[payload.unitId]?.hasEjected)
        continue;
      currentSession = appendEvent(
        currentSession,
        createPilotHitEvent(
          currentSession.id,
          currentSession.events.length,
          turn,
          phase,
          payload.unitId,
          payload.wounds,
          payload.totalWounds,
          payload.source,
          payload.consciousnessCheckRequired,
          payload.consciousnessCheckPassed,
        ),
      );
    }
  }

  return currentSession;
}

// Checks the event log, not currentState.destroyed: a fatal PilotHit marks the
// unit destroyed before its UnitDestroyed event is appended.
export function hasUnitDestroyedEvent(
  session: Pick<IGameSession, 'events'>,
  unitId: string,
): boolean {
  return session.events.some(
    (event) =>
      event.type === GameEventType.UnitDestroyed &&
      (event.payload as IUnitDestroyedPayload).unitId === unitId,
  );
}

/**
 * Idempotent per unit (L0-05): later hits in the same phase still apply
 * damage, but a unit is destroyed, and credited as a kill, exactly once.
 */
export function buildUnitDestroyedEventOnce(
  history: readonly IGameEvent[],
  input: ICreateUnitDestroyedEventInput,
): IGameEvent | undefined {
  return hasUnitDestroyedEvent({ events: history }, input.unitId)
    ? undefined
    : createUnitDestroyedEvent(input);
}

export function appendUnitDestroyedEvent<Log extends ICombatLog>(
  session: Log,
  input: {
    readonly turn: number;
    readonly phase: GamePhase;
    readonly unitId: string;
    readonly cause: IUnitDestroyedPayload['cause'];
  },
): Log {
  const event = buildUnitDestroyedEventOnce(session.events, {
    gameId: session.id,
    sequence: session.events.length,
    ...input,
  });
  return event ? appendEvent(session, event) : session;
}

const DEFAULT_REAR_ARMOR: Record<
  'center_torso' | 'left_torso' | 'right_torso',
  number
> = {
  center_torso: 10,
  left_torso: 7,
  right_torso: 7,
};

/** What a hit on the unit reads, without its critical slots. */
export function buildDamageStateWithoutCriticals(
  unit: IUnitGameState,
  attackerPosition?: IHexCoordinate,
): IUnitDamageState {
  const armorRecord = unit.armor as CombatLocationValues;
  const structureRecord = unit.structure as CombatLocationValues;

  return {
    armor: armorRecord,
    rearArmor: {
      center_torso:
        armorRecord.center_torso_rear ?? DEFAULT_REAR_ARMOR.center_torso,
      left_torso: armorRecord.left_torso_rear ?? DEFAULT_REAR_ARMOR.left_torso,
      right_torso:
        armorRecord.right_torso_rear ?? DEFAULT_REAR_ARMOR.right_torso,
    },
    structure: structureRecord,
    destroyedLocations: unit.destroyedLocations as CombatLocation[],
    armorTypeByLocation: unit.armorTypeByLocation,
    ...cowlArmorAgainst(unit, attackerPosition),
    pilotWounds: unit.pilotWounds,
    pilotToughness: unit.pilotToughness,
    pilotConscious: unit.pilotConscious,
    crewType: unit.crewType,
    crewSeats: unit.crewSeats,
    pilotAbilities: unit.abilities,
    neuralInterfaceActive: unit.neuralInterfaceActive,
    edgePointsRemaining: unit.edgePointsRemaining,
    unitId: unit.id,
    destroyed: unit.destroyed,
    ...shieldFacts(unit),
  };
}

/**
 * A unit's damage state. It carries the unit's critical slots, so callers that
 * roll their own criticals pass `rollCriticalHits: false` to `resolveDamage`
 * and record its `criticalEvents`, the engine slots a lost side torso took.
 */
export function buildDamageStateFromUnit(
  unit: IUnitGameState,
  attackerPosition?: IHexCoordinate,
): IUnitDamageState {
  return {
    ...buildDamageStateWithoutCriticals(unit, attackerPosition),
    criticalContext: {
      unitId: unit.id,
      manifest: criticalSlotsNow(unit),
      componentDamage:
        unit.componentDamage ?? buildDefaultComponentDamageState(),
      gyroType: unit.gyroType,
    },
  };
}

export function buildWeaponAttackDataMap<
  T extends { readonly weaponId: string },
>(weaponAttacks: readonly T[] | undefined): Map<string, T> {
  const weaponDataMap = new Map<string, T>();
  if (weaponAttacks) {
    for (const weaponAttack of weaponAttacks) {
      weaponDataMap.set(weaponAttack.weaponId, weaponAttack);
    }
  }
  return weaponDataMap;
}
