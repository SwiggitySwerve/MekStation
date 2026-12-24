/**
 * The cluster table rolls of an autocannon: the shots of an Ultra, Rotary or
 * rapid-fire gun that hit, and the pellets of an LB-X cluster round. The
 * firing pilot's abilities and a Low Profile glancing blow move both rolls
 * (WeaponHandler.java:2345-2371). Kept out of this folder's barrel, which the
 * pilot modifiers import.
 */
import type { IMissileShotContext } from '../missileGuidance';

import { lbxRack } from '../autocannonModes';
import {
  getLowProfileClusterModifier,
  getPilotClusterModifier,
} from '../specialWeaponMechanics/missileMechanics';
import { weaponTypeFromMountId } from '../weaponTypeText';
import { lookupClusterHits } from './hitTable';

/** The mount facts these rolls read. */
export interface IClusterRollWeapon {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  readonly shortRange: number;
  readonly mediumRange: number;
}

export type IClusterRollContext = IMissileShotContext & {
  readonly attackRange?: number;
};

/** The firing pilot's cluster roll bonus with this mount at this range. */
export function pilotClusterModifier(
  weapon: Omit<IClusterRollWeapon, 'damage'>,
  context: IClusterRollContext | undefined,
): number {
  return getPilotClusterModifier({
    abilities: context?.attackerAbilities,
    designatedClusterWeaponType: context?.designatedClusterWeaponType,
    weaponId: weaponTypeFromMountId(weapon.id),
    weaponName: weapon.name,
    range: context?.attackRange,
    shortRange: weapon.shortRange,
    mediumRange: weapon.mediumRange,
  });
}

/** -4 on a Low Profile glancing blow, otherwise 0. */
export function lowProfileClusterModifier(
  context: IClusterRollContext | undefined,
): number {
  return getLowProfileClusterModifier({
    lowProfile: context?.targetLowProfile,
    attackRoll: context?.attackRoll,
    toHitNumber: context?.toHitNumber,
  });
}

/** 2d6 on one column of the cluster table, moved by the pilot and the target. */
function rollColumn(
  column: number,
  weapon: IClusterRollWeapon,
  d6Roller: () => number,
  context: IClusterRollContext | undefined,
): number {
  return lookupClusterHits(
    d6Roller() +
      d6Roller() +
      pilotClusterModifier(weapon, context) +
      lowProfileClusterModifier(context),
    column,
  );
}

/**
 * Shots that hit when an Ultra, Rotary or rapid-fire autocannon hits: a single
 * shot lands without a roll, more roll on the cluster table
 * (UltraWeaponHandler.java:92-111, MegaMek's default; its two-roll Ultra rule
 * is an option that is off). Each shot that hits finds its own location.
 */
export function rateOfFireHits(options: {
  readonly weapon: IClusterRollWeapon;
  readonly shotsFired: number;
  readonly d6Roller: () => number;
  readonly clusterContext: IClusterRollContext;
}): number {
  const { clusterContext, d6Roller, shotsFired, weapon } = options;
  if (shotsFired <= 1) return 1;
  return rollColumn(shotsFired, weapon, d6Roller, clusterContext);
}

/**
 * Pellets of an LB-X cluster round that hit, each for 1 damage in its own
 * location (LBXHandler.java:95-117).
 */
export function clusterRoundPellets(options: {
  readonly weapon: IClusterRollWeapon;
  readonly d6Roller: () => number;
  readonly clusterContext?: IClusterRollContext;
}): number {
  const { clusterContext, d6Roller, weapon } = options;
  const column =
    lbxRack(weapon.id, weapon.name) ?? Math.max(1, Math.round(weapon.damage));
  return rollColumn(column, weapon, d6Roller, clusterContext);
}

/**
 * The groups a hit with such a gun lands in: a burst's shots, each with the
 * gun's damage, or a cluster round's pellets. A conventional platoon takes
 * every shot or pellet in one lump (UltraWeaponHandler.java:255-280,
 * LBXHandler.java:75-100).
 */
export function autocannonDamageGroups(options: {
  readonly weapon: IClusterRollWeapon;
  readonly shotsFired: number;
  readonly clusterRound: boolean;
  readonly targetIsPlatoon: boolean;
  readonly d6Roller: () => number;
  readonly clusterContext: IClusterRollContext;
}): readonly number[] {
  const { clusterRound, shotsFired, targetIsPlatoon, weapon } = options;
  if (targetIsPlatoon) return [weapon.damage * shotsFired];
  return clusterRound
    ? Array.from({ length: clusterRoundPellets(options) }, () => 1)
    : Array.from({ length: rateOfFireHits(options) }, () => weapon.damage);
}
