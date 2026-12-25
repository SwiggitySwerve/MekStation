/**
 * Defensive Systems Module
 *
 * Implements BattleTech defensive weapon systems:
 * - AMS: Name the systems that intercept missiles
 * - TAG: Designate target for semi-guided LRM
 */

import type { ITargetStatusFlags } from './types';

// =============================================================================
// Weapon Type Detection
// =============================================================================

export function isAMS(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return (
    id === 'ams' ||
    id.endsWith('-ams') ||
    id.includes('anti-missile') ||
    id === 'clan-ams' ||
    id === 'is-ams'
  );
}

/** A TAG by name or id. A C3 master is one too: ISC3M.java:48 and
 * ISC3MBS.java:48 extend TAGWeapon (MegaMek 48fcb2f64a1b). */
export function isTAG(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return (
    /(?:^|[-\s])tag(?:$|[-\s])/.test(id) ||
    id === 'c3 master computer' ||
    id === 'c3 boosted master'
  );
}

// =============================================================================
// 13.7: TAG Designation
// =============================================================================

/**
 * Check if a target is TAG-designated.
 * TAG designation enables semi-guided LRM and provides targeting bonus.
 */
export function isTargetTAGDesignated(
  targetStatus: ITargetStatusFlags,
): boolean {
  return targetStatus.tagDesignated === true;
}
