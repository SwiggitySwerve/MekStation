import type {
  IGameEvent,
  IGameSession,
  IToHitModifier,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
/**
 * TAG and Narc in a session's attack resolution. MegaMek fires TAG in the
 * offboard phase, before the weapon phase (ComputeToHitIsImpossible.java:
 * 668-675, 48fcb2f64a1b). There is no such phase here: TAG shots resolve before
 * the other shots of the same weapon phase, so a semi-guided missile fired in
 * it can use the mark.
 */
import { entryAt } from '@/utils/indexed';

import type { DiceRoller } from './diceTypes';
import type { IResolveWeaponHitInput } from './gameSessionAttackResolution.hit';

import { findBoundIndirectSpotter } from './attackResolutionLifecycle';
import {
  designatorMarkerPayload,
  firstNemesisHit,
  isTagDesignatorWeapon,
  podAttachLocation,
} from './designatorMarkers';
import { calculateFiringArc, firingArcToString } from './firingArc';
import { createAttackResolvedEvent } from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { resolveBattleMechHitLocation } from './gameSessionAttackResolution.hitLocation';
import { appendEvent } from './gameSessionCore';
import { homesOnBeacon } from './indirectFire';
import { loadedSemiGuided } from './indirectFireSemiGuided';
import { extractTargetIndirectBeaconStatus } from './indirectFireSpotters';
import { getObliqueAttackerBonus } from './spaModifiers/catalog';
import { semiGuidedTagResolutionToHit } from './toHit/semiGuidedTagModifiers';

export const isTagShot = (weaponId: string, weaponName?: string): boolean =>
  isTagDesignatorWeapon({ id: weaponId, name: weaponName });

/**
 * Whether the bound spotter or a beacon lets an indirect shot reach infantry
 * that a building protects from the attacker, by the rule of a new order
 * (`resolveIndirectFire`).
 */
export function indirectShotReachesInside(
  session: IGameSession,
  attackEvent: IGameEvent,
  weapon: Pick<IWeaponAttackData, 'weaponId' | 'weaponName'>,
  isProtectedFrom: (unit: IUnitGameState) => boolean,
): boolean {
  const { attackerId, targetId } =
    attackEvent.payload as IResolveWeaponHitInput['payload'];
  const { currentState, events } = session;
  const { abilities, pilotSpas, side } = entryAt(
    currentState.units,
    attackerId,
  );
  if (getObliqueAttackerBonus(pilotSpas ?? abilities ?? []) < 0) return false;
  const { weaponId, weaponName } = weapon;
  const spotterId = findBoundIndirectSpotter(
    events,
    attackEvent,
    weaponId,
    true,
  )?.spotterId;
  const spotter = spotterId && currentState.units[spotterId];
  if (spotter && !isProtectedFrom(spotter)) return true;
  const beacons = extractTargetIndirectBeaconStatus(currentState, targetId);
  return (
    homesOnBeacon(weaponId, weaponName) &&
    [...beacons.narcMarkedByTeams, ...beacons.inarcMarkedByTeams].includes(side)
  );
}

/** The number to roll: the declared one, less what a mark made since allows. */
export function markedToHitNumber(
  session: IGameSession,
  attackEvent: IGameEvent,
  weaponId: string,
  indirect: boolean,
): number | undefined {
  const payload = attackEvent.payload as IResolveWeaponHitInput['payload'];
  const weapon = payload.weaponAttacks?.find((w) => w.weaponId === weaponId);
  const { units } = session.currentState;
  const target = units[payload.targetId];
  if (!weapon || !target?.tagDesignated) return undefined;
  const spotter = findBoundIndirectSpotter(
    session.events,
    attackEvent,
    weaponId,
    indirect,
  );
  return semiGuidedTagResolutionToHit(
    weapon.toHitNumber ?? payload.toHitNumber,
    weapon.modifiers ?? payload.modifiers,
    {
      isSemiGuided: loadedSemiGuided(
        usableAmmo(entryAt(units, payload.attackerId)),
        {
          id: weaponId,
          name: weapon.weaponName,
        },
      ),
      targetTagDesignated: true,
      isIndirectFire: indirect,
      spotterAttacked: spotter?.spotterAttackedThisTurn,
    },
  );
}

/**
 * A TAG, Narc or iNarc hit: no damage, and the mark. TAG rolls no location
 * (TAGHandler.java:61-92); a pod rolls one and stays there.
 * `familyEvents` are the hit of a target with its own hit table.
 */
export function resolveDesignatorHit(
  input: IResolveWeaponHitInput,
  familyEvents: readonly IGameEvent[] | undefined,
): IGameSession | undefined {
  const { session, attackerId, targetId, weaponId, turn } = input;
  const mark = designatorMarkerPayload({
    attackerId,
    targetId,
    weapon: { id: weaponId, name: input.weaponName },
    ammo: input.ammoBinIdForResolved ?? undefined,
    teamId: session.currentState.units[attackerId]?.side,
    turn,
  });
  if (!mark) return undefined;

  let location: string | undefined;
  let absorbed = false;
  if (mark.marker !== 'tag') {
    if (familyEvents) {
      const hit = familyEvents.find(
        ({ type }) => type === GameEventType.AttackResolved,
      )?.payload as { location?: string } | undefined;
      location = hit?.location;
    } else {
      const rolled = resolveBattleMechHitLocation(input);
      absorbed = rolled.absorbedByPartialCover;
      location = podAttachLocation(
        input.targetState.destroyedLocations,
        rolled.hitLocationResult.location,
      );
    }
  }

  const resolved = appendEvent(
    session,
    createAttackResolvedEvent(
      session.id,
      session.events.length,
      turn,
      attackerId,
      targetId,
      weaponId,
      input.attackRollTotal,
      input.weaponToHitNumber,
      !absorbed,
      location,
      0,
      input.weaponData.heat,
      input.arcString,
      input.ammoBinIdForResolved,
    ),
  );
  if (absorbed) return resolved;
  return appendEvent(resolved, {
    ...createEventBase(
      resolved.id,
      resolved.events.length,
      GameEventType.DesignatorMarkerApplied,
      turn,
      resolved.currentState.phase,
      attackerId,
    ),
    payload: { ...mark, ...(location !== undefined ? { location } : {}) },
  });
}

/**
 * Roll the shots a Nemesis pod drew, in order (MissileWeaponHandler.java:
 * 704-745): the first that hits takes the missiles. A miss is recorded, with no
 * heat of its own, and the missiles fly on.
 */
export function rollNemesisShots(
  session: IGameSession,
  attackerId: string,
  weapon: IWeaponAttackData,
  ammoBinId: string | null,
  roll: () => ReturnType<DiceRoller>,
): {
  session: IGameSession;
  taken?: {
    readonly targetId: string;
    readonly toHitNumber: number;
    readonly modifiers: readonly IToHitModifier[];
    readonly roll: ReturnType<DiceRoller>;
  };
} {
  let current = session;
  const hit = firstNemesisHit(weapon.nemesisShots ?? [], {
    destroyed: (targetId) =>
      current.currentState.units[targetId]?.destroyed !== false,
    roll,
    miss: ({ targetId, toHitNumber }, thrown) => {
      const { units } = current.currentState;
      const target = entryAt(units, targetId);
      current = appendEvent(
        current,
        createAttackResolvedEvent(
          current.id,
          current.events.length,
          current.currentState.turn,
          attackerId,
          targetId,
          weapon.weaponId,
          thrown.total,
          toHitNumber,
          false,
          undefined,
          undefined,
          0,
          firingArcToString(
            calculateFiringArc(
              entryAt(units, attackerId).position,
              target.position,
              target.facing,
            ),
          ),
          ammoBinId,
        ),
      );
    },
  });
  return {
    session: current,
    ...(hit && { taken: { ...hit.shot, roll: hit.thrown } }),
  };
}
