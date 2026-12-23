/**
 * The one owner of weapons that lose damage with distance. Battles, the
 * simulator and the previews read it. Its numbers are here because the
 * equipment catalog has only the short-range damage of these weapons.
 */
interface IRangeDamage {
  readonly short: readonly [hexes: number, damage: number];
  readonly medium: readonly [hexes: number, damage: number];
  /** Every distance past the medium range. */
  readonly farther: number;
}

/** MegaMek 48fcb2f64a1b; the class that sets the damage follows each weapon. */
const RANGE_DAMAGE: Readonly<Record<string, IRangeDamage>> = {
  // ISSnubNosePPC.java:66-76.
  'snub-nose ppc': { short: [9, 10], medium: [13, 8], farther: 5 },
  // ISHGaussRifle.java:78-84. The improved one always does 22.
  'heavy gauss rifle': { short: [6, 25], medium: [13, 20], farther: 10 },
  // ISVariableSpeedPulseLaserSmall.java:75-77, -Medium:74-76, -Large:75-77.
  'small variable speed pulse laser': {
    short: [2, 5],
    medium: [4, 4],
    farther: 3,
  },
  'medium variable speed pulse laser': {
    short: [2, 9],
    medium: [5, 7],
    farther: 5,
  },
  'large variable speed pulse laser': {
    short: [4, 11],
    medium: [8, 9],
    farther: 7,
  },
};

/**
 * What a hit does over `distance` hexes: `damage`, unless the weapon loses
 * power on the way. Without a distance it is the short-range damage.
 */
export function damageAtRange(
  weaponName: string,
  damage: number,
  distance: number | undefined,
): number {
  const weapon = RANGE_DAMAGE[weaponName.toLowerCase()];
  if (!weapon || distance === undefined) return damage;
  if (distance <= weapon.short[0]) return weapon.short[1];
  return distance <= weapon.medium[0] ? weapon.medium[1] : weapon.farther;
}
