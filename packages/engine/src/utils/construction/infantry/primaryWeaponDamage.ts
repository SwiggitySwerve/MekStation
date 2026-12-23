/** MegaMek 48fcb2f64a1b, MMConstants.java:123, ConvInfantry.java:1544,1594. */
export const INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP = 0.6;

/**
 * Whether the primary weapon's damage is being capped by the formula —
 * mirrors MegaMek `Infantry.primaryWeaponDamageCapped()`
 * (`getPrimaryWeaponDamage() > INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP`).
 */
export function isPrimaryWeaponDamageCapped(
  primaryWeaponDamage: number | undefined,
): boolean {
  return (
    primaryWeaponDamage !== undefined &&
    primaryWeaponDamage > INFANTRY_PRIMARY_WEAPON_DAMAGE_CAP
  );
}
