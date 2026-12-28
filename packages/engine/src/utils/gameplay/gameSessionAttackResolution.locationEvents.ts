/**
 * The events the locations of one damage result write to a combat log, shared
 * by ordinary hits and ammunition explosions.
 */
import type { CombatLocation, ILocationDamage } from '@/types/gameplay';
import type { GamePhase } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
  createTransferDamageEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionCore';

/** The arm that newly went with this destroyed side torso. */
export function cascadedArmFor(
  location: string,
  newlyDestroyed: readonly string[],
): 'left_arm' | 'right_arm' | undefined {
  if (location === 'left_torso' && newlyDestroyed.includes('left_arm')) {
    return 'left_arm';
  }
  if (location === 'right_torso' && newlyDestroyed.includes('right_arm')) {
    return 'right_arm';
  }
  return undefined;
}

/**
 * For each struck location in order: the damage, then the location lost and
 * the arm that went with it, then the damage that transfers.
 */
export function appendLocationDamageEvents<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly damageResult: {
    readonly state: {
      readonly destroyedLocations: readonly CombatLocation[];
    };
    readonly result: {
      readonly locationDamages: readonly ILocationDamage[];
    };
  };
  readonly previousDestroyedLocations: readonly string[];
  readonly turn: number;
  readonly unitId: string;
  /** Left out, the events are of the weapon attack phase. */
  readonly phase?: GamePhase;
  /** What a damage event records besides the location's own numbers. */
  readonly extraFields: (
    locationDamage: ILocationDamage,
    session: Log,
    isFirst: boolean,
  ) => Partial<
    Pick<
      Parameters<typeof createDamageAppliedEvent>[0],
      'phaseDamage' | 'cowlDamage' | 'shieldAbsorbed' | 'mountJamRoll'
    >
  >;
}): Log {
  const { phase, turn, unitId } = input;
  const previous = new Set<string>(input.previousDestroyedLocations);
  const newlyDestroyed = input.damageResult.state.destroyedLocations.filter(
    (location) => !previous.has(location),
  );

  let currentSession = input.session;
  const { locationDamages } = input.damageResult.result;
  for (const locationDamage of locationDamages) {
    const isFirst = locationDamage === locationDamages[0];
    currentSession = appendEvent(
      currentSession,
      createDamageAppliedEvent({
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        turn,
        phase,
        unitId,
        location: locationDamage.location,
        damage: locationDamage.damage,
        ...input.extraFields(locationDamage, currentSession, isFirst),
        armorRemaining: locationDamage.armorRemaining,
        structureRemaining: locationDamage.structureRemaining,
        locationDestroyed: locationDamage.destroyed,
      }),
    );

    if (locationDamage.destroyed) {
      const cascadedArm = cascadedArmFor(
        locationDamage.location,
        newlyDestroyed,
      );
      currentSession = appendEvent(
        currentSession,
        createLocationDestroyedEvent({
          gameId: currentSession.id,
          sequence: currentSession.events.length,
          turn,
          phase,
          unitId,
          location: locationDamage.location,
          cascadedTo: cascadedArm,
          viaTransfer: !isFirst,
        }),
      );
      if (cascadedArm) {
        currentSession = appendEvent(
          currentSession,
          createLocationDestroyedEvent({
            gameId: currentSession.id,
            sequence: currentSession.events.length,
            turn,
            phase,
            unitId,
            location: cascadedArm,
            viaTransfer: false,
          }),
        );
      }
    }

    if (
      locationDamage.transferredDamage > 0 &&
      locationDamage.transferLocation
    ) {
      currentSession = appendEvent(
        currentSession,
        createTransferDamageEvent({
          gameId: currentSession.id,
          sequence: currentSession.events.length,
          turn,
          phase,
          unitId,
          fromLocation: locationDamage.location,
          toLocation: locationDamage.transferLocation,
          damage: locationDamage.transferredDamage,
        }),
      );
    }
  }
  return currentSession;
}
