import type { ILocationDamage } from '@/types/gameplay';

/**
 * Hardened and Ferro-Lamellor armor: the one owner of what they do to a hit,
 * for BattleMechs and vehicles. MegaMek 48fcb2f64 TWDamageManager.java:3482-3745
 * (applyEntityArmorDamage).
 *
 * Hardened armor loses half a point per point of damage. MegaMek stores that
 * half as a flag beside a rounded-up total; here the armor value itself is
 * fractional (7.5 is MegaMek's 8 with the flag set).
 *
 * Armor-piercing ammunition and re-engineered lasers, which ignore both
 * reductions, are not modelled as damage types, so every hit is reduced.
 */
type SpecialArmor = 'hardened' | 'ferrolamellor';

/** Armor type names per location, in catalog or display spelling. */
export type ArmorTypeByLocation = Readonly<Record<string, string>>;

export interface IArmorAbsorption {
  /** Armor points lost; a multiple of a half for hardened armor. */
  readonly armorDamage: number;
  /** Damage that goes on to the internal structure. */
  readonly remainingDamage: number;
  /**
   * What the armor adds to the unit's damage this phase, when that is not
   * simply the points of damage it absorbed.
   */
  readonly armorPhaseDamage?: number;
}

/** The special armor named by a catalog or display type, if it is one. */
export function specialArmorFor(
  armorType: string | undefined,
): SpecialArmor | undefined {
  const name = armorType?.toLowerCase().replace(/[^a-z]/g, '');
  return name === 'hardened' || name === 'ferrolamellor' ? name : undefined;
}

/** Take `damage` on `armor` points of the given type. */
export function absorbWithArmor(
  armor: number,
  damage: number,
  armorType?: string,
): IArmorAbsorption {
  if (armor <= 0) return { armorDamage: 0, remainingDamage: damage };

  const special = specialArmorFor(armorType);
  if (special === 'hardened') {
    // Each point stops two; a full absorption counts half, rounded down.
    const absorbed = Math.min(armor * 2, damage);
    return {
      armorDamage: absorbed / 2,
      remainingDamage: damage - absorbed,
      armorPhaseDamage: absorbed === damage ? Math.floor(damage / 2) : absorbed,
    };
  }

  const reduced =
    special === 'ferrolamellor' ? Math.floor((damage * 4) / 5) : damage;
  const armorDamage = Math.min(armor, reduced);
  const remainingDamage = reduced - armorDamage;
  if (special === undefined) return { armorDamage, remainingDamage };
  return {
    armorDamage,
    remainingDamage,
    // :3706-3708 counts the absorbed points twice when the armor is broken.
    armorPhaseDamage: remainingDamage > 0 ? 2 * armorDamage : armorDamage,
  };
}

/**
 * True when armor reduced a hit to nothing, which also cancels its pilot
 * damage and through-armor critical (:3491-3495).
 */
export function armorNegatedHit(
  hit:
    | Pick<
        ILocationDamage,
        | 'damage'
        | 'armorDamage'
        | 'structureDamage'
        | 'transferredDamage'
        | 'destroyed'
      >
    | undefined,
): boolean {
  return (
    hit !== undefined &&
    hit.damage > 0 &&
    !hit.destroyed &&
    hit.armorDamage + hit.structureDamage + hit.transferredDamage === 0
  );
}

/**
 * Modifier to the through-armor critical roll for the location hit: -2 when
 * hardened armor absorbed the whole hit (:3664-3668).
 */
export function hardenedCriticalModifier(
  hit: Pick<ILocationDamage, 'armorDamage'> &
    Partial<Pick<ILocationDamage, 'structureDamage' | 'transferredDamage'>> & {
      readonly location: string;
    },
  armorTypeByLocation: ArmorTypeByLocation | undefined,
): number {
  return hit.armorDamage > 0 &&
    !hit.structureDamage &&
    !hit.transferredDamage &&
    specialArmorFor(armorTypeByLocation?.[hit.location]) === 'hardened'
    ? -2
    : 0;
}

/**
 * Damage a resolved hit adds to the unit's total for the phase: the incoming
 * damage, unless special armor counted some of it differently.
 */
export function phaseDamageOf(
  locationDamages: readonly ILocationDamage[],
  incomingDamage: number,
): number {
  if (locationDamages.every((hit) => hit.phaseDamage === undefined)) {
    return incomingDamage;
  }
  return locationDamages.reduce(
    (total, hit) =>
      total + (hit.phaseDamage ?? hit.armorDamage + hit.structureDamage),
    0,
  );
}

/**
 * The `phaseDamage` entry of a DamageApplied event, when what the location adds
 * to the phase total differs from its `damage`. That includes what the location
 * passes on, which the next location's event counts, so a location adds only
 * what it keeps (TWDamageManager.java:1083).
 */
export function phaseDamageField(hit: {
  readonly damage: number;
  readonly transferredDamage: number;
  readonly phaseDamage?: number;
}): {
  readonly phaseDamage?: number;
} {
  if (hit.phaseDamage !== undefined) return { phaseDamage: hit.phaseDamage };
  return hit.transferredDamage > 0
    ? { phaseDamage: hit.damage - hit.transferredDamage }
    : {};
}

/**
 * The same for exploding ammunition: a location adds the armor blown off and
 * the structure lost (TWRulesExplosions.java:118-119, TWDamageManager.java:1012
 * and 1086), not what CASE vents or what moves on.
 */
export function explosionPhaseDamageField(
  hit: Pick<ILocationDamage, 'armorDamage' | 'damage' | 'structureDamage'>,
): { readonly phaseDamage?: number } {
  const kept = hit.armorDamage + hit.structureDamage;
  return kept === hit.damage ? {} : { phaseDamage: kept };
}
