import type { ILocationDamage } from '@/types/gameplay';
/**
 * Hardened, Ferro-Lamellor, Impact-Resistant and Reflective armor: the one
 * owner of what they do to a hit, for BattleMechs, vehicles and aircraft, and
 * of what reflective and reactive suits do for battle armor.
 * Impact resistance works on 'Mechs alone (:3237-3238). ProtoMechs get none of
 * it (:3228-3249). MegaMek 48fcb2f64 TWDamageManager.java:3482-3745
 * (applyEntityArmorDamage). The heat
 * that reflective armor keeps out is in targetHeat.ts.
 *
 * Hardened armor loses half a point per point of damage. MegaMek stores that
 * half as a flag beside a rounded-up total; here the armor value itself is
 * fractional (7.5 is MegaMek's 8 with the flag set).
 *
 * Armor-piercing autocannon rounds and tandem charges are not reduced by hardened or
 * Ferro-Lamellor armor (:3485-3490,3615-3619). Anti-armor missiles do 3 to
 * the armor their acid eats, which then reduces nothing (:3313-3328,3486-3490).
 */
import type { IAmmoSlotState } from '@/types/gameplay';

import { isEnergyWeapon } from '../ammoTracking/weapons';
import { isSingleMissileWeapon } from '../amsEligibilityAssignment';
import {
  ANTI_ARMOR_MISSILE_DAMAGE,
  antiArmorRaisesDamage,
  isAntiArmorBin,
} from '../antiArmorMissiles';
import { isArmorPiercingBin } from '../armorPiercing';
import { isPopUpMineLauncher } from '../battlearmor/popUpMines';
import { isMissileClusterWeapon } from '../clusterWeapons/missileRack';
import { isMortar } from '../indirectFire';
import { isTandemChargeBin } from '../tandemCharge';
import { weaponTypeText } from '../weaponTypeText';
import { isPlasmaCannon, isPlasmaRifle } from './plasmaCannon';

type SpecialArmor = 'hardened' | 'ferrolamellor';

/**
 * What a hit is, where armor cares: a hit of an energy or heat weapon, an
 * impact such as a punch, a kick, a charge or a fall (HitData.java:231-233), an
 * armor-piercing round (ACAPHandler.java:66) or tandem-charge missile
 * (SRMTandemChargeHandler.java:71), an anti-armor missile
 * (SRMAXHandler.java:60) or an artillery blast. Every other hit has no kind.
 */
export type ArmorHitKind =
  | 'energy'
  | 'physical'
  | 'armor-piercing'
  | 'anti-armor'
  | 'area-effect';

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

/** Armor that makes critical hits rarer; it changes no damage. */
export function isAblationArmor(armorType: string | undefined): boolean {
  const name = armorType?.toLowerCase().replace(/[^a-z]/g, '');
  return name === 'antipenetrativeablation';
}

/** The armor whose effect depends on the kind of hit, if the type is one. */
export function hitKindArmorFor(
  armorType: string | undefined,
): 'impactresistant' | 'reflective' | undefined {
  const name = armorType?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  if (name === 'impactresistant') return name;
  return name.includes('reflective') ? 'reflective' : undefined;
}

/**
 * The kind of a weapon's hit: armor-piercing or anti-armor by the bin its round came from,
 * energy for weapons that fire without ammunition and for plasma weapons. A
 * re-engineered laser ignores armor reductions
 * (ReengineeredLaserWeaponHandler.java:54), so it has no kind.
 */
export function weaponHitKind(
  weaponId: string,
  weaponName: string | undefined,
  bin?: Pick<IAmmoSlotState, 'munition'> | null,
): ArmorHitKind | undefined {
  if (isArmorPiercingBin(bin) || isTandemChargeBin(bin))
    return 'armor-piercing';
  if (isAntiArmorBin(bin)) return 'anti-armor';
  const text = weaponTypeText(weaponId, weaponName);
  if (/re-?engineered/i.test(text)) return undefined;
  return isEnergyWeapon(text) ||
    isPlasmaRifle(weaponId, text) ||
    isPlasmaCannon(weaponId, text)
    ? 'energy'
    : undefined;
}

/** Half a hit, one point staying one (:3548-3575). */
function halfDamage(damage: number): number {
  return damage > 1 ? Math.floor(damage / 2) : damage;
}

/**
 * What a weapon's hit does to a trooper in a suit of this armor: a reflective
 * suit halves energy and heat, a reactive one missiles (:3548-3575). Unlike
 * other units' reflective armor it takes nothing extra from a blow or a blast
 * (:3521,3535), and artillery reaches a squad unflagged as area damage, so
 * reactive armor does not halve it (AreaEffectHelper.java:688-689).
 */
export function battleArmorDamage(
  damage: number,
  armorType: string | undefined,
  { weaponId, weaponName }: { weaponId: string; weaponName: string },
  bin?: Pick<IAmmoSlotState, 'munition'> | null,
): number {
  const kind = weaponHitKind(weaponId, weaponName, bin);
  if (hitKindArmorFor(armorType) === 'reflective')
    return kind === 'energy' ? halfDamage(damage) : damage;
  const halved =
    armorType?.toLowerCase() === 'reactive' &&
    kind !== 'anti-armor' &&
    (isMissileClusterWeapon(weaponId, weaponName) ||
      isSingleMissileWeapon(weaponId, weaponName) ||
      isMortar(weaponId, weaponName));
  return halved ? halfDamage(damage) : damage;
}

/** Take `damage` on `armor` points of the given type. */
export function absorbWithArmor(
  armor: number,
  damage: number,
  armorType?: string,
  hitKind?: ArmorHitKind,
  /** False for a unit that is no 'Mech. */
  isMek = true,
): IArmorAbsorption {
  if (armor <= 0) return { armorDamage: 0, remainingDamage: damage };

  if (hitKind === 'anti-armor' && antiArmorRaisesDamage(armorType, isMek)) {
    // Never more than the armor left, so nothing goes on (:3322).
    const armorDamage = Math.min(armor, ANTI_ARMOR_MISSILE_DAMAGE);
    return {
      armorDamage,
      remainingDamage: 0,
      ...(armorDamage === damage ? {} : { armorPhaseDamage: armorDamage }),
    };
  }

  const special = specialArmorFor(armorType);
  if (special !== undefined && hitKind === 'armor-piercing') {
    // Point for point; a half point of hardened armor stops a whole one
    // (:3692-3694).
    const absorbed = Math.min(Math.ceil(armor), damage);
    const armorDamage = Math.min(armor, absorbed);
    return {
      armorDamage,
      remainingDamage: damage - absorbed,
      ...(absorbed === armorDamage ? {} : { armorPhaseDamage: absorbed }),
    };
  }
  if (special === 'hardened') {
    // Each point stops two; a full absorption counts half, rounded down.
    const absorbed = Math.min(armor * 2, damage);
    return {
      armorDamage: absorbed / 2,
      remainingDamage: damage - absorbed,
      armorPhaseDamage: absorbed === damage ? Math.floor(damage / 2) : absorbed,
    };
  }

  const resistance = hitKindArmorFor(armorType);
  if (hitKind === 'physical' && resistance === 'impactresistant' && isMek) {
    // Two points for every three, at least one (TWRulesArmor.java:163).
    const reduced = Math.max(1, 2 * Math.floor(damage / 3) + (damage % 3));
    const armorDamage = Math.min(armor, reduced);
    return {
      armorDamage,
      remainingDamage: reduced - armorDamage,
      armorPhaseDamage: armorDamage,
    };
  }
  if (
    (hitKind === 'physical' || hitKind === 'area-effect') &&
    resistance === 'reflective'
  ) {
    // An impact or a blast hurts more, by up to half the armor left
    // (:3520-3547).
    const raised = damage + Math.min(damage, Math.floor(armor / 2));
    if (armor >= raised) {
      return {
        armorDamage: raised,
        remainingDamage: 0,
        armorPhaseDamage: raised,
      };
    }
    // Armor that breaks stops half of itself, counted twice (:3698-3708).
    const stopped = Math.ceil(armor / 2);
    return {
      armorDamage: armor,
      remainingDamage: damage - stopped,
      armorPhaseDamage: 2 * stopped,
    };
  }

  // Half of an energy hit, one point staying one (:3548-3559).
  const halved = hitKind === 'energy' && resistance === 'reflective';
  let reduced = damage;
  if (special === 'ferrolamellor') reduced = Math.floor((damage * 4) / 5);
  else if (halved) reduced = halfDamage(damage);
  const armorDamage = Math.min(armor, reduced);
  const remainingDamage = reduced - armorDamage;
  if (special === undefined && !halved) {
    return { armorDamage, remainingDamage };
  }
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
        | 'cowlDamage'
        | 'shieldAbsorbed'
      >
    | undefined,
): boolean {
  if (hit?.shieldAbsorbed && hit.damage === 0) return true;
  return (
    hit !== undefined &&
    hit.damage > 0 &&
    !hit.destroyed &&
    // A cowl stops the damage, not the blow to the pilot (:1228).
    !hit.cowlDamage &&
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
 * The modifier of the critical roll a pop-up mine adds where it strikes,
 * whether or not the armor held: -2 on hardened armor. Undefined for another
 * weapon (PopUpMineLauncherHandler.java:155-164).
 */
export function popUpMineCriticalModifier(
  weaponId: string,
  weaponName: string | undefined,
  location: string | undefined,
  armorTypeByLocation: ArmorTypeByLocation | undefined,
): number | undefined {
  if (!location || !isPopUpMineLauncher(weaponId, weaponName)) return undefined;
  return specialArmorFor(armorTypeByLocation?.[location]) === 'hardened'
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
 * What a DamageApplied event records beside its `damage`: what a cowl or a
 * shield stopped, and `phaseDamage` when what the location adds to the phase total differs.
 * That includes what the location passes on, which the next location's event
 * counts, so a location adds only what it keeps (TWDamageManager.java:1083).
 */
export function phaseDamageField(
  hit: Pick<
    ILocationDamage,
    | 'damage'
    | 'transferredDamage'
    | 'phaseDamage'
    | 'cowlDamage'
    | 'shieldAbsorbed'
  >,
): Pick<ILocationDamage, 'phaseDamage' | 'cowlDamage' | 'shieldAbsorbed'> {
  const phaseDamage =
    hit.phaseDamage ??
    (hit.transferredDamage > 0
      ? hit.damage - hit.transferredDamage
      : undefined);
  return {
    ...(phaseDamage === undefined ? {} : { phaseDamage }),
    ...(hit.cowlDamage === undefined ? {} : { cowlDamage: hit.cowlDamage }),
    ...(hit.shieldAbsorbed ? { shieldAbsorbed: hit.shieldAbsorbed } : {}),
  };
}

/**
 * What exploding ammunition adds to the phase total in a location: the armor
 * blown off and the structure lost (TWRulesExplosions.java:118-119,
 * TWDamageManager.java:1012 and 1086), not what CASE vents or what moves on.
 */
export function explosionPhaseDamage(
  hit: Pick<ILocationDamage, 'armorDamage' | 'phaseDamage' | 'structureDamage'>,
): number {
  return hit.phaseDamage ?? hit.armorDamage + hit.structureDamage;
}

/** `explosionPhaseDamage` as its DamageApplied event records it. */
export function explosionPhaseDamageField(
  hit: Pick<
    ILocationDamage,
    'armorDamage' | 'damage' | 'phaseDamage' | 'structureDamage'
  >,
): { readonly phaseDamage?: number } {
  const kept = explosionPhaseDamage(hit);
  return kept === hit.damage ? {} : { phaseDamage: kept };
}
