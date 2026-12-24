/**
 * Hits of one battle armor weapon that is not an infantry weapon (those use
 * `resolvePlatoonFire`). MegaMek 48fcb2f64. Battle armor builds no heat.
 *
 * Shots are counted per firing, not per missile or trooper: a squad's launcher
 * uses one shot of its bin each time it fires (AmmoWeaponHandler.java:93).
 *
 * Not modelled: swarming (one hit, WeaponHandler.java:576).
 */

import type { D6Roller } from '../diceTypes';

import { damageGroups, rollClusterHits } from '../infantry/platoonFire';

/** Missiles per damage group (MissileWeaponHandler.java:303-305). */
const MISSILE_GROUP = 5;
/** Damage of one SRM, which is its own group (SRMHandler.java:66-84). */
const SRM_DAMAGE = 2;

interface ISquadWeaponParams {
  /** The shooting strength: troopers alive when the phase began. */
  readonly activeTroopers: number;
  /** `squad`: every trooper has one. `trooper` and `support`: one weapon. */
  readonly carriedBy: 'squad' | 'trooper' | 'support';
  readonly isMissile: boolean;
  /** Missiles per launcher; required for a missile weapon. */
  readonly rackSize?: number;
  /** Damage of one shot, or of one missile. */
  readonly damagePerHit: number;
  /** The target is a conventional infantry platoon. */
  readonly targetIsPlatoon?: boolean;
  /** A building next door: nothing misses. */
  readonly everyShotHits?: boolean;
  readonly d6Roller: D6Roller;
}

interface ISquadWeaponHits {
  /** Weapons or missiles that hit. */
  readonly hits: number;
  /** Damage amounts that each roll their own hit location. */
  readonly groups: number[];
  /** The 2d6 cluster rolls made. */
  readonly rolls: number[];
}

/**
 * A squad weapon hits with a cluster table roll of the shooting strength, one
 * location each (WeaponHandler.java:570-593); a support weapon or a single
 * trooper's hits once. Missiles roll the table with all the squad's missiles
 * (MissileWeaponHandler.java:261-268): SRMs land one by one, others in fives.
 *
 * Against a platoon the groups are the weapon damage to convert, again for
 * each hit, on the infantry damage table (WeaponHandler.java:1779-1784); a
 * missile weapon then lands one launcher per shooter without a cluster roll
 * (MissileWeaponHandler.java:103-117).
 */
export function resolveSquadWeaponHits({
  activeTroopers,
  carriedBy,
  isMissile,
  rackSize,
  damagePerHit,
  targetIsPlatoon = false,
  everyShotHits = false,
  d6Roller,
}: ISquadWeaponParams): ISquadWeaponHits {
  const shooters =
    carriedBy === 'squad' ? activeTroopers : Math.min(activeTroopers, 1);
  const repeat = (count: number, damage: number): number[] =>
    Array.from({ length: count }, () => damage);

  if (isMissile) {
    if (rackSize === undefined)
      throw new Error('A missile weapon needs its rack size');
    if (targetIsPlatoon)
      return {
        hits: shooters,
        groups: repeat(shooters, rackSize * damagePerHit),
        rolls: [],
      };
    // One launcher's rack, however many fire (MissileWeaponHandler.java:255-259).
    const { hits, rolls } = everyShotHits
      ? { hits: Math.min(shooters, 1) * rackSize, rolls: [] }
      : rollClusterHits(rackSize * shooters, d6Roller);
    const groups =
      damagePerHit === SRM_DAMAGE
        ? repeat(hits, damagePerHit)
        : damageGroups(hits, MISSILE_GROUP).map((n) => n * damagePerHit);
    return { hits, groups, rolls };
  }

  if (carriedBy !== 'squad' || shooters < 1)
    return {
      hits: shooters,
      groups: repeat(shooters, damagePerHit),
      rolls: [],
    };
  // WeaponHandler.java:578.
  const { hits, rolls } = everyShotHits
    ? { hits: shooters, rolls: [] }
    : rollClusterHits(shooters, d6Roller);
  return { hits, groups: repeat(hits, damagePerHit), rolls };
}
