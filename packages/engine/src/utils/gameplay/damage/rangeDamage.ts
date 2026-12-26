/**
 * The one owner of weapons that lose damage with distance. Battles, the
 * simulator and the previews read it. Its numbers are here because the
 * equipment catalog has only the short-range damage of these weapons.
 */
import {
  EXTENDED_LRM_MINIMUM,
  isExtendedLrm,
} from '../clusterWeapons/missileRack';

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
  // Battle armor's "VSP" ones are the same: ISBALaserVSPSmall.java:74-76,
  // ISBALaserVSPMedium.java:73-75.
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
 * The two launchers that keep their to-hit penalty and also lose damage at or
 * inside minimum range. A Thunderbolt does half, rounded down
 * (TWRulesWeapons.java:206-214). An Extended LRM launcher, whose damage is one
 * for each missile, keeps half its missiles, rounded up
 * (LRMHandler.java:362-371, TWRulesWeapons.java:88-94); `missileRack.ts` cuts
 * its cluster roll to the same number.
 */
function damageInsideMinimum(
  weaponName: string,
  damage: number,
  distance: number,
): number | undefined {
  if (/^thunderbolt \d+/i.test(weaponName) && distance <= 5)
    return Math.floor(damage / 2);
  if (isExtendedLrm(weaponName) && distance <= EXTENDED_LRM_MINIMUM)
    return Math.ceil(damage / 2);
  return undefined;
}

/**
 * What a hit does over `distance` hexes: `damage`, unless the weapon loses
 * power on the way. Without a distance it is the short-range damage.
 */
export function damageAtRange(
  weaponName: string,
  damage: number,
  distance: number | undefined,
  /** An aircraft in flight has no minimum range (WeaponType.java:1156). */
  inFlight = false,
): number {
  if (distance === undefined) return damage;
  const halved = inFlight
    ? undefined
    : damageInsideMinimum(weaponName, damage, distance);
  if (halved !== undefined) return halved;
  const weapon =
    RANGE_DAMAGE[
      weaponName.toLowerCase().replace(' vsp ', ' variable speed pulse ')
    ];
  if (!weapon) return damage;
  if (distance <= weapon.short[0]) return weapon.short[1];
  return distance <= weapon.medium[0] ? weapon.medium[1] : weapon.farther;
}
