/**
 * Catalog weapon damage as one launcher-total number. A numeric catalog
 * damage is returned as is; an `"N/missile"` (or `"M-N/missile"`) descriptor is
 * multiplied by the rack size read from the trailing number of `weaponId`; any
 * other text is 0.
 */
export function resolveCatalogDamage(
  damage: number | string,
  weaponId: string,
): number {
  if (typeof damage === 'number') return damage;

  const [, damagePerMissile] =
    damage.match(/^(?:\d+\s*-\s*)?(\d+)\s*\/\s*missile$/i) ?? [];
  if (!damagePerMissile) {
    return 0;
  }
  const perMissile = parseInt(damagePerMissile, 10);
  const [, rackSize] = weaponId.match(/(\d+)(?!.*\d)/) ?? [];
  if (!rackSize) {
    return perMissile;
  }
  const missileCount = parseInt(rackSize, 10);
  return perMissile * missileCount;
}
