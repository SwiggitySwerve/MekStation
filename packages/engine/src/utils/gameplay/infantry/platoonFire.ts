/**
 * Fire of infantry weapons: a platoon's small arms, and the anti-personnel
 * weapons battle armor carries. MegaMek 48fcb2f64.
 *
 * Not modelled, with what each would add (InfantryWeaponHandler.java):
 *  - TSM implant: +0.14 damage per trooper at range 0 (:129-133);
 *  - prosthetic enhancements, extraneous limbs: each enhancement's damage per
 *    trooper at range 0 (:139-214);
 *  - enhanced prosthetic tail: +0.21 per trooper at range 0 (:219-224);
 *  - beast mounts: at range 0, the mount's vehicle damage, or its burst dice
 *    against conventional infantry (:233-244).
 * Also absent: glancing blows (-4 on the cluster roll, :101-107), point-blank
 * building shots (every trooper hits, :112-119), and non-penetrating weapons
 * (:265-272). A swarming platoon's fire is in `battlearmor/swarm.ts`.
 */

import { INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP } from '@/utils/construction/infantry/primaryWeaponDamage';

import type { D6Roller } from '../diceTypes';

import { countClusterHits, rollClusterParts } from '../clusterWeapons/hitTable';

/** Damage of one group of a platoon's fire (InfantryWeaponHandler.java:92-94). */
const DAMAGE_GROUP = 2;

interface IDamagePerTrooperParams {
  /** `InfantryWeapon.getInfantryDamage()` of the primary weapon. */
  readonly primaryDamage: number;
  readonly secondaryDamage?: number;
  readonly squadSize: number;
  readonly secondaryPerSquad?: number;
}

/**
 * Damage each trooper adds: the primary weapon's, capped at 0.6, for the
 * troopers without a secondary, plus the secondaries', averaged over the squad
 * (ConvInfantry.java:1535-1558).
 */
export function infantryDamagePerTrooper({
  primaryDamage,
  secondaryDamage = 0,
  squadSize,
  secondaryPerSquad = 0,
}: IDamagePerTrooperParams): number {
  const primary = Math.min(INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP, primaryDamage);
  return (
    (primary * (squadSize - secondaryPerSquad) +
      secondaryDamage * secondaryPerSquad) /
    squadSize
  );
}

/**
 * Cluster table result for `size`, rolling 2d6 for each column the size is
 * split into (Compute.java:5579-5594). Nothing is rolled for a size below 1.
 */
export function rollClusterHits(
  size: number,
  d6Roller: D6Roller,
): { hits: number; rolls: number[] } {
  if (size < 1) return { hits: 0, rolls: [] };
  const parts = rollClusterParts(size, () => d6Roller() + d6Roller());
  return { hits: countClusterHits(parts), rolls: parts.map((p) => p.roll) };
}

/** `total` cut into groups of `size`, the last one holding the remainder. */
export function damageGroups(total: number, size: number): number[] {
  const groups: number[] = [];
  for (let left = total; left > 0; left -= size)
    groups.push(Math.min(size, left));
  return groups;
}

interface IPlatoonFireParams {
  /** The shooting strength: troopers alive when the phase began. */
  readonly survivingTroopers: number;
  readonly damagePerTrooper: number;
  /** The target is a conventional infantry platoon. */
  readonly targetIsPlatoon: boolean;
  readonly targetIsMechanized: boolean;
  /** A burst weapon, or a primary weapon over the damage cap. */
  readonly burst: boolean;
  readonly d6Roller: D6Roller;
}

interface IPlatoonFireResult {
  readonly troopersHit: number;
  readonly damage: number;
  /** Damage amounts that each roll their own hit location. */
  readonly groups: number[];
}

/**
 * A hit by infantry weapons: troopers hit come from the cluster table
 * (InfantryWeaponHandler.java:93-125); damage is per-trooper damage times
 * them, rounded (:227), plus 1D6 for a burst weapon against a platoon
 * (:246-256), halved against mechanized infantry (:257-259). It lands in
 * groups of 2, or whole on a platoon.
 */
export function resolvePlatoonFire({
  survivingTroopers,
  damagePerTrooper,
  targetIsPlatoon,
  targetIsMechanized,
  burst,
  d6Roller,
}: IPlatoonFireParams): IPlatoonFireResult {
  const troopersHit = rollClusterHits(survivingTroopers, d6Roller).hits;
  if (troopersHit === 0) return { troopersHit, damage: 0, groups: [] };
  let damage = Math.round(damagePerTrooper * troopersHit);
  if (targetIsPlatoon && burst) damage += d6Roller();
  if (targetIsMechanized) damage = Math.floor(damage / 2);
  const groups = damageGroups(
    damage,
    targetIsPlatoon ? Math.max(damage, 1) : DAMAGE_GROUP,
  );
  return { troopersHit, damage, groups };
}
