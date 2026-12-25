/**
 * Missile Mechanics Module
 *
 * Implements BattleTech missile weapon resolution:
 * - Artemis IV/prototype IV/V: +2/+1/+3 cluster table roll bonus
 * - Narc/iNarc: +2 cluster table roll bonus for NARC-compatible missiles vs
 *   marked target, only when no linked Artemis guidance is present
 * - Low Profile: -4 cluster table roll penalty on a low-profile glancing blow
 * - MRM with an Apollo: -1 to the cluster roll (Total Warfare)
 */

// =============================================================================
// Weapon Type Detection
// =============================================================================
import type {
  IClusterModifiers,
  ITargetStatusFlags,
  IWeaponEquipmentFlags,
} from './types';

import { isLowProfileGlancingRoll } from '../quirkModifiers/targetingQuirks';
import { hasSPA } from '../spaModifiers/canonicalize';
import { isSameWeaponType } from '../spaModifiers/weaponSpecialists';
import { TORPEDO_FAMILY } from '../underwaterAttacks';

const TORPEDO_LAUNCHER = new RegExp(String.raw`${TORPEDO_FAMILY}[\s-]?\d`, 'i');

export function isMissileWeapon(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return (
    id.includes('lrm') ||
    id.includes('srm') ||
    id.includes('mml') ||
    id.includes('mrm') ||
    id.includes('atm') ||
    TORPEDO_LAUNCHER.test(id)
  );
}

/**
 * Autocannons of every kind, Gauss rifles, 'Mech rifles and machine guns: the
 * weapons MegaMek flags both ballistic and direct fire. Artillery is not.
 */
export function isDirectFireBallisticWeapon(weaponType: string): boolean {
  return /\bu?r?h?v?ac\b|autocannon|gauss|machine[ -]?gun|\brifle \(/i.test(
    weaponType,
  );
}

export function isArtemisCompatibleMissileWeapon(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  if (id.includes('streak')) return false;
  // `torpedo` is the ammunition type of an LRT or SRT mount (LRTWeapon.java).
  return (
    ['lrm', 'srm', 'mml', 'torpedo'].some((kind) => id.includes(kind)) ||
    TORPEDO_LAUNCHER.test(id)
  );
}

export function isNarcCompatibleMissileWeapon(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  if (id.includes('streak')) return false;
  return (
    id.includes('lrm') ||
    id.includes('srm') ||
    id.includes('mml') ||
    id.includes('nlrm') ||
    TORPEDO_LAUNCHER.test(id)
  );
}

export function isMRM(weaponId: string): boolean {
  return (
    weaponId.toLowerCase().startsWith('mrm') ||
    weaponId.toLowerCase().includes('mrm')
  );
}

export function isNarc(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return id === 'narc' || id === 'inarc' || id.includes('narc');
}

export function isSemiGuidedLRM(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return /semi[-\s]?guided/.test(id) || /\bsg[-\s]?lrm\b/.test(id);
}

// =============================================================================
// 13.5: Artemis IV/prototype IV/V Cluster Bonus
// =============================================================================

function isArtemisSuppressedByECM(targetStatus: ITargetStatusFlags): boolean {
  return (
    targetStatus.flightPathEcmAffected === true ||
    targetStatus.ecmProtected === true
  );
}

/**
 * Calculate Artemis IV cluster table bonus.
 * +2 to cluster hit table roll when equipped and linked.
 * Nullified by enemy ECM, indirect fire, and active stealth on the attacker.
 */
export function getArtemisIVBonus(
  equipment: IWeaponEquipmentFlags,
  targetStatus: ITargetStatusFlags,
): number {
  if (!equipment.hasArtemisIV) return 0;
  if (targetStatus.isIndirectFire) return 0;
  if (isArtemisSuppressedByECM(targetStatus)) return 0;
  if (targetStatus.attackerStealthActive) return 0;
  return 2;
}

/**
 * Calculate prototype Artemis IV cluster table bonus.
 * +1 to cluster hit table roll when equipped and linked.
 */
export function getPrototypeArtemisIVBonus(
  equipment: IWeaponEquipmentFlags,
  targetStatus: ITargetStatusFlags,
): number {
  if (!equipment.hasPrototypeArtemisIV) return 0;
  if (targetStatus.isIndirectFire) return 0;
  if (isArtemisSuppressedByECM(targetStatus)) return 0;
  if (targetStatus.attackerStealthActive) return 0;
  return 1;
}

/**
 * Calculate Artemis V cluster table bonus.
 * +3 to cluster hit table roll when equipped and linked.
 */
export function getArtemisVBonus(
  equipment: IWeaponEquipmentFlags,
  targetStatus: ITargetStatusFlags,
): number {
  if (!equipment.hasArtemisV) return 0;
  if (targetStatus.isIndirectFire) return 0;
  if (isArtemisSuppressedByECM(targetStatus)) return 0;
  if (targetStatus.attackerStealthActive) return 0;
  return 3;
}

// =============================================================================
// 13.6: Narc/iNarc Beacon
// =============================================================================

/**
 * Calculate Narc beacon cluster table bonus.
 * +2 to cluster hit table roll for NARC-compatible missile attacks against narced target.
 * Nullified by enemy ECM.
 */
export function getNarcBonus(targetStatus: ITargetStatusFlags): number {
  if (!targetStatus.narcedTarget) return 0;
  if (targetStatus.isIndirectFire) return 0;
  if (targetStatus.ecmProtected) return 0; // ECM nullifies Narc
  return 2;
}

// =============================================================================
// 13.8: MRM Cluster Column Modifier
// =============================================================================

/**
 * An MRM launcher rolls on the cluster table with -1 when an Apollo system aims
 * it, and with no modifier otherwise (TWRulesWeapons.java:113-118). The Core
 * rules turn it round (CoreRulesWeapons.java:122-127), but give MRMs no +1 to
 * hit either (`toHit/weaponAccuracy.ts`).
 */
export function getMRMClusterModifier(
  weaponId: string,
  hasApollo = false,
): number {
  return hasApollo && isMRM(weaponId) ? -1 : 0;
}

/**
 * ATM missiles guide themselves: +2 to the cluster roll without Artemis or
 * Narc, lost to ECM or to the attacker's own active stealth armor
 * (ATMHandler.java:236-252, MegaMek 48fcb2f64). Improved ATMs follow their own
 * handler and are not covered here.
 */
export function getATMClusterBonus(
  weaponId: string,
  targetStatus: ITargetStatusFlags,
): number {
  if (!/(?<!i|improved )atm/i.test(weaponId)) return 0;
  if (isArtemisSuppressedByECM(targetStatus)) return 0;
  return targetStatus.attackerStealthActive ? 0 : 2;
}

/**
 * Low Profile cluster modifier: -4 only on a low-profile glancing blow, i.e.
 * the target has the quirk and the attack roll equals the to-hit number or
 * exceeds it by one (MegaMek 48fcb2f64 WeaponHandler.java:2345-2346,
 * 2445-2449). Quirk presence alone, or a missing roll, changes nothing.
 */
export function getLowProfileClusterModifier(
  targetStatus: ITargetStatusFlags,
): number {
  if (targetStatus.lowProfile !== true) return 0;
  return isLowProfileGlancingRoll(
    targetStatus.attackRoll,
    targetStatus.toHitNumber,
  )
    ? -4
    : 0;
}

function designationMatchesWeapon(
  designatedWeaponType: string,
  weaponId: string,
  weaponName?: string,
): boolean {
  return [weaponId, weaponName].some(
    (value) =>
      typeof value === 'string' &&
      isSameWeaponType(value, designatedWeaponType),
  );
}

export function getSandblasterClusterModifier(options: {
  readonly hasSandblaster?: boolean;
  readonly weaponId: string;
  readonly weaponName?: string;
  readonly designatedWeaponType?: string;
  readonly range?: number;
  readonly shortRange?: number;
  readonly mediumRange?: number;
}): number {
  const {
    designatedWeaponType,
    hasSandblaster,
    mediumRange,
    range,
    shortRange,
    weaponId,
    weaponName,
  } = options;

  if (hasSandblaster !== true || !designatedWeaponType) return 0;
  if (range === undefined || shortRange === undefined) return 0;
  if (!designationMatchesWeapon(designatedWeaponType, weaponId, weaponName)) {
    return 0;
  }

  if (mediumRange !== undefined && range > mediumRange) return 2;
  if (range > shortRange) return 3;
  return 4;
}

/**
 * Cluster roll bonus of the firing pilot: Sandblaster with its chosen weapon,
 * else Cluster Master +2, else Cluster Hitter +1; the best one only
 * (WeaponHandler.java:2358-2371).
 */
export function getPilotClusterModifier(shot: {
  readonly abilities?: readonly string[];
  readonly designatedClusterWeaponType?: string;
  readonly weaponId: string;
  readonly weaponName?: string;
  readonly range?: number;
  readonly shortRange?: number;
  readonly mediumRange?: number;
}): number {
  const abilities = shot.abilities ?? [];
  const sandblaster = getSandblasterClusterModifier({
    ...shot,
    hasSandblaster: hasSPA(abilities, 'sandblaster'),
    designatedWeaponType: shot.designatedClusterWeaponType,
  });
  if (sandblaster > 0) return sandblaster;
  if (hasSPA(abilities, 'cluster_master')) return 2;
  return hasSPA(abilities, 'cluster_hitter') ? 1 : 0;
}

// =============================================================================
// 13.5-13.8: Combined Cluster Modifier Calculator
// =============================================================================

/**
 * Calculate total cluster roll modifier from all source-backed cluster-table
 * sources. Semi-guided TAG behavior is intentionally excluded here because the
 * source-backed behavior is to-hit target-movement and indirect-fire relief.
 */
export function calculateClusterModifiers(
  weaponId: string,
  equipment: IWeaponEquipmentFlags,
  targetStatus: ITargetStatusFlags,
  pilotBonus: number = 0,
): IClusterModifiers {
  // MegaMek resolves guidance through one if / else-if chain (48fcb2f64
  // LRMHandler.java:249-343, MissileWeaponHandler.java:145-245): once linked
  // Artemis guidance with Artemis-capable ammo is active, the Narc branch is
  // never reached, even when ECM or stealth cancels the Artemis bonus.
  // `hasArtemis*` flags are hydrated only with Artemis-capable ammo.
  const artemisGuidanceLinked =
    isArtemisCompatibleMissileWeapon(weaponId) &&
    (equipment.hasArtemisIV === true ||
      equipment.hasPrototypeArtemisIV === true ||
      equipment.hasArtemisV === true);
  const artemisBonus = artemisGuidanceLinked
    ? equipment.hasArtemisV
      ? getArtemisVBonus(equipment, targetStatus)
      : equipment.hasArtemisIV
        ? getArtemisIVBonus(equipment, targetStatus)
        : getPrototypeArtemisIVBonus(equipment, targetStatus)
    : 0;
  const narcBonus =
    !artemisGuidanceLinked && isNarcCompatibleMissileWeapon(weaponId)
      ? getNarcBonus(targetStatus)
      : 0;
  const lowProfilePenalty = getLowProfileClusterModifier(targetStatus);
  const mrmPenalty = getMRMClusterModifier(weaponId, equipment.hasApollo);
  const atmBonus = getATMClusterBonus(weaponId, targetStatus);

  return {
    artemisBonus,
    narcBonus,
    lowProfilePenalty,
    pilotBonus,
    mrmPenalty,
    atmBonus,
    total:
      artemisBonus +
      narcBonus +
      lowProfilePenalty +
      pilotBonus +
      mrmPenalty +
      atmBonus,
  };
}
