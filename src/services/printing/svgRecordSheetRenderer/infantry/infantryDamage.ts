/**
 * Damage per trooper of a conventional infantry platoon, transcribed from
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * `ConvInfantry.java:1535-1555` `getDamagePerTrooper()`, without its Improved
 * Magnetic Pulse combat state. The primary weapon is capped at 0.6 (09/2021
 * errata). It is a transcription, not a design: do not alter the formula.
 */

import { INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP } from '@/utils/construction/infantry/primaryWeaponDamage';

import { INFANTRY_MAX_TROOPERS } from '../templateElementIds';

/**
 * Inputs to the damage-per-trooper formula. Mirrors the MegaMek
 * `Infantry` fields the Java method reads: `primaryWeapon`,
 * `secondaryWeapon`, `squadSize`, `secondaryWeaponsPerSquad`.
 */
export interface InfantryDamageInput {
  /**
   * The primary weapon's canonical per-trooper damage
   * (`InfantryWeapon.getInfantryDamage()`). `undefined` reproduces the
   * Java `null == primaryWeapon` guard — no primary weapon means zero
   * damage per trooper.
   */
  readonly primaryWeaponDamage: number | undefined;
  /**
   * The secondary weapon's canonical per-trooper damage. `undefined`
   * reproduces the Java `null != secondaryWeapon` guard — no secondary
   * weapon contributes nothing.
   */
  readonly secondaryWeaponDamage?: number;
  /** Troopers per squad (`squadSize`). */
  readonly squadSize: number;
  /** Secondary weapons carried per squad (`secondaryWeaponsPerSquad`). */
  readonly secondaryWeaponsPerSquad: number;
}

/**
 * Damage per trooper; 0 without a primary weapon. `squadSize` must be at
 * least 1.
 */
export function getDamagePerTrooper(input: InfantryDamageInput): number {
  // Java: `if (null == primaryWeapon) { return 0; }`
  if (input.primaryWeaponDamage === undefined) {
    return 0;
  }
  // Java: `Math.min(INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP, primaryWeapon.getInfantryDamage())`
  const adjustedDamage = Math.min(
    INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP,
    input.primaryWeaponDamage,
  );
  // Java: `adjustedDamage * (squadSize - secondaryWeaponsPerSquad)`
  let damage =
    adjustedDamage * (input.squadSize - input.secondaryWeaponsPerSquad);
  // Java: `if (null != secondaryWeapon) { damage += secondaryWeapon.getInfantryDamage() * secondaryWeaponsPerSquad; }`
  if (input.secondaryWeaponDamage !== undefined) {
    damage += input.secondaryWeaponDamage * input.secondaryWeaponsPerSquad;
  }
  // Java: `return damage / squadSize;`
  return damage / input.squadSize;
}

/**
 * Generate the `DAMAGE+j` row for the infantry record sheet.
 *
 * For each trooper count `j` in `1..30` (the `damage_1`..`damage_30`
 * template slots — `INFANTRY_MAX_TROOPERS`), the rendered value is
 * `round(perTrooper × j)`, matching MegaMek `PrintInfantry`:
 * `setTextField(DAMAGE + j, (int) Math.round(getDamagePerTrooper() * j))`.
 *
 * @returns an array of 30 integers, index `i` holding the `DAMAGE+(i+1)`
 *   value (so `result[0]` is the `j=1` value, `result[29]` the `j=30`).
 */
export function generateDamageRow(perTrooper: number): readonly number[] {
  const row: number[] = [];
  for (let j = 1; j <= INFANTRY_MAX_TROOPERS; j++) {
    // MegaMek `PrintInfantry`: `(int) Math.round(getDamagePerTrooper() * j)`.
    row.push(Math.round(perTrooper * j));
  }
  return row;
}
