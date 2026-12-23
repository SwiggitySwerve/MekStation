/**
 * Weapons whose catalog record says 0 because MegaMek computes their damage in
 * the weapon handler (48fcb2f64): a rocket launcher and a Hyper-Assault Gauss
 * rifle do 1 per projectile (MissileWeaponHandler.java:308, HAGWeaponHandler
 * calcDamagePerHit), a Thunderbolt its size in one block
 * (ThunderBoltWeaponHandler.java, damage per shot of its ammunition).
 */
const DAMAGE_IS_WEAPON_SIZE = /^(?:clan-)?(?:rl|hag|thunderbolt)-?(\d+)(?!\d)/i;

/**
 * Catalog weapon damage as one launcher-total number. A numeric catalog
 * damage is returned as is, except the 0 of `DAMAGE_IS_WEAPON_SIZE`; an `"N/missile"` (or `"M-N/missile"`)
 * descriptor is multiplied by the rack size read from the trailing number of
 * `weaponId`; any other text is 0.
 */
export function resolveCatalogDamage(
  damage: number | string,
  weaponId: string,
): number {
  if (typeof damage === 'number') {
    const size = damage === 0 ? DAMAGE_IS_WEAPON_SIZE.exec(weaponId) : null;
    return size ? parseInt(size[1], 10) : damage;
  }

  const match = damage.match(/^(?:\d+\s*-\s*)?(\d+)\s*\/\s*missile$/i);
  if (!match) {
    return 0;
  }
  const perMissile = parseInt(match[1], 10);
  const idMatch = weaponId.match(/(\d+)(?!.*\d)/);
  if (!idMatch) {
    return perMissile;
  }
  const missileCount = parseInt(idMatch[1], 10);
  return perMissile * missileCount;
}

/**
 * The damage a catalog screen prints: the record's own value, or the weapon's
 * size where the record says 0 because the handler computes it.
 */
export function displayCatalogDamage<T extends number | string>(
  damage: T,
  weaponId: string,
): T | number {
  return damage === 0 ? resolveCatalogDamage(0, weaponId) : damage;
}
