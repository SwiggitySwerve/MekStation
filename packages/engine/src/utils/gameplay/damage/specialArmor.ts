import type { ILocationDamage } from '@/types/gameplay';
/**
 * Hardened, Ferro-Lamellor, Impact-Resistant, Reflective, Reactive and
 * Ballistic-Reinforced armor: the one owner of what they do to a hit, for
 * BattleMechs, vehicles and aircraft, and of what reflective and reactive suits
 * do for battle armor.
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
 * Reactive armor halves missiles and area effects, tandem charges included
 * (:3560-3575); Ballistic-Reinforced armor missiles and ballistic weapons,
 * armor-piercing and anti-armor rounds included (:3502-3513).
 */
import type { IAmmoSlotState, IUnitGameState } from '@/types/gameplay';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import { isEnergyWeapon } from '../ammoTracking/weapons';
import { isSingleMissileWeapon } from '../amsEligibilityAssignment';
import {
  ANTI_ARMOR_MISSILE_DAMAGE,
  antiArmorRaisesDamage,
  isAntiArmorBin,
} from '../antiArmorMissiles';
import { isArmorPiercingBin } from '../armorPiercing';
import { isAutocannon } from '../autocannonModes';
import { isPopUpMineLauncher } from '../battlearmor/popUpMines';
import { isMissileClusterWeapon } from '../clusterWeapons/missileRack';
import { isMortar } from '../indirectFire';
import { isDirectFireBallisticWeapon } from '../specialWeaponMechanics/missileMechanics';
import { isTandemChargeBin } from '../tandemCharge';
import { weaponTypeText } from '../weaponTypeText';
import { isPlasmaCannon, isPlasmaRifle } from './plasmaCannon';

type SpecialArmor = 'hardened' | 'ferrolamellor';

/**
 * What a hit is, where armor cares: a hit of an energy or heat weapon, an
 * impact such as a punch, a kick, a charge or a fall (HitData.java:231-233), a
 * missile or mortar shell (MissileWeaponHandler.java:90,
 * MekMortarHandler.java:65), a ballistic weapon (AmmoWeaponHandler.java:70), an
 * armor-piercing round (ACAPHandler.java:66), a tandem-charge missile
 * (SRMTandemChargeHandler.java:71), an anti-armor missile
 * (SRMAXHandler.java:60) or an area effect. Every other hit has no kind.
 */
export type ArmorHitKind =
  | 'energy'
  | 'physical'
  | 'missile'
  | 'ballistic'
  | 'armor-piercing'
  | 'tandem-charge'
  | 'anti-armor'
  | 'area-effect';

/** Ballistic weapons that are neither autocannons, rifle cannons, Gauss nor machine guns. */
const OTHER_BALLISTIC =
  /(?<![a-z])hag(?![a-z])|magshot|recoilless|rivet|nail gun|(?<![a-z])m[\s-]?pod/i;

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
 * The kind of a weapon's hit: armor-piercing, tandem-charge or anti-armor by
 * the bin its round came from, energy for lasers, PPCs, flamers and plasma,
 * then missile or ballistic by the weapon. A re-engineered laser ignores armor
 * reductions (ReengineeredLaserWeaponHandler.java:54), and the hit of an
 * infantry weapon has no type (InfantryWeaponHandler.java:502), so neither has
 * a kind.
 *
 * A battle armor squad's guns, mortars, LB-X and plasma rifle fire through a
 * plain WeaponHandler, BAMGHandler or BALBXHandler, which set no type
 * (WeaponHandler.java:140), so they have no kind either. Its pop-up mine is
 * ballistic (PopUpMineLauncherHandler extends AmmoWeaponHandler).
 */
export function weaponHitKind(
  weaponId: string,
  weaponName: string | undefined,
  bin?: Pick<IAmmoSlotState, 'munition'> | null,
  /** The shooter's facts on this weapon, which tell infantry and battle armor. */
  facts?: Pick<ISmallUnitWeaponFacts, 'damagePerTrooper' | 'carriedBy'>,
): ArmorHitKind | undefined {
  if (facts?.damagePerTrooper !== undefined) return undefined;
  if (isTandemChargeBin(bin)) return 'tandem-charge';
  if (isArmorPiercingBin(bin)) return 'armor-piercing';
  if (isAntiArmorBin(bin)) return 'anti-armor';
  const text = weaponTypeText(weaponId, weaponName);
  if (/re-?engineered/i.test(text)) return undefined;
  const squad =
    facts !== undefined &&
    facts.carriedBy !== 'platoon' &&
    facts.carriedBy !== 'fieldGun';
  if (isPlasmaRifle(weaponId, text)) return squad ? undefined : 'energy';
  if (isEnergyWeapon(text) || isPlasmaCannon(weaponId, text)) return 'energy';
  if (isMortar(weaponId, text)) return squad ? undefined : 'missile';
  if (
    isMissileClusterWeapon(weaponId, text) ||
    isSingleMissileWeapon(weaponId, text)
  )
    return 'missile';
  if (isPopUpMineLauncher(weaponId, text)) return 'ballistic';
  return !squad &&
    (isAutocannon(weaponId, text) ||
      isDirectFireBallisticWeapon(text) ||
      OTHER_BALLISTIC.test(text))
    ? 'ballistic'
    : undefined;
}

/** Whether armor of this type halves a hit of this kind (:3502-3575). */
export function armorHalves(
  armorType: string | undefined,
  hitKind: ArmorHitKind | undefined,
): boolean {
  const name = armorType?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  if (name.includes('reflective')) return hitKind === 'energy';
  const missile = hitKind === 'missile' || hitKind === 'tandem-charge';
  if (name.includes('reactive')) return missile || hitKind === 'area-effect';
  return (
    name.includes('ballisticreinforced') &&
    (missile ||
      hitKind === 'ballistic' ||
      hitKind === 'armor-piercing' ||
      hitKind === 'anti-armor')
  );
}

/** Half a hit, one point staying one (:3548-3575). */
function halfDamage(damage: number): number {
  return damage > 1 ? Math.floor(damage / 2) : damage;
}

/**
 * What a hit does to a trooper with `armor` left in a suit of this type: a
 * reflective suit halves energy and heat, a reactive one missiles
 * (:3560-3575), and an anti-armor missile does 3 to either, or the armor left
 * (:3313-3328). Unlike other units' reflective armor it takes nothing extra
 * from a blow or a blast (:3521,3535). Artillery and bombs reach a squad
 * unflagged as area damage (AreaEffectHelper.java:688-689), so only an
 * explosion's hit arrives as `area-effect`.
 */
export function battleArmorDamage(
  damage: number,
  armorType: string | undefined,
  hitKind: ArmorHitKind | undefined,
  armor: number,
): number {
  if (hitKind === 'anti-armor' && armor > 0)
    return antiArmorRaisesDamage(armorType, false)
      ? Math.min(armor, ANTI_ARMOR_MISSILE_DAMAGE)
      : damage;
  return armorHalves(armorType, hitKind) ? halfDamage(damage) : damage;
}

/**
 * What a hit of the weapon counts against this target on average, for previews
 * and the computer player: reduced by each armored location through the same
 * `absorbWithArmor` / `armorHalves` rule the battle uses, averaged over the
 * target's locations or, for a squad, its living troopers. Undefined when no
 * armor of the target reduces the weapon.
 */
export function damagePastHalvingArmor(
  target: Partial<
    Pick<
      IUnitGameState,
      'armor' | 'armorTypeByLocation' | 'structure' | 'combatState'
    >
  >,
  weapon: { readonly id: string; readonly name: string },
  bin?: Pick<IAmmoSlotState, 'munition'> | null,
  facts?: Pick<ISmallUnitWeaponFacts, 'damagePerTrooper' | 'carriedBy'>,
): ((damage: number) => number) | undefined {
  const hitKind = weaponHitKind(weapon.id, weapon.name, bin, facts);
  const squad = target.combatState?.kind === 'squad';
  const isMek = !target.combatState;
  const combatArmor: Readonly<Record<string, number>> | undefined =
    target.combatState?.kind === 'vehicle'
      ? (target.combatState.state.armor as
          | Readonly<Record<string, number>>
          | undefined)
      : target.combatState?.kind === 'aero'
        ? (target.combatState.state.armorByArc as unknown as
            | Readonly<Record<string, number>>
            | undefined)
        : undefined;
  const locations = Object.entries(target.armorTypeByLocation ?? {})
    .filter(([location]) => !squad || (target.structure?.[location] ?? 1) > 0)
    .map(([location, type]) => ({
      armor: combatArmor?.[location] ?? target.armor?.[location] ?? Infinity,
      type,
    }));
  // Anti-armor's damage increase is accounted for by `antiArmorShare`; here we
  // apply only reductions so acid is neither double-counted nor reduced on
  // Ferro-Lamellor (TWDamageManager.java:3313-3328,3486-3490).
  const past = (armor: number, type: string | undefined, damage: number) => {
    if (!(armor > 0) || !(damage > 0)) return damage;
    if (squad) return armorHalves(type, hitKind) ? halfDamage(damage) : damage;
    if (hitKind === 'anti-armor' && antiArmorRaisesDamage(type, isMek)) {
      return damage;
    }
    const { armorDamage, remainingDamage } = absorbWithArmor(
      armor,
      damage,
      type,
      hitKind,
      isMek,
    );
    return armorDamage + remainingDamage;
  };
  if (!locations.some(({ armor, type }) => past(armor, type, 2) < 2)) {
    return undefined;
  }
  return (damage) =>
    locations.reduce(
      (sum, { armor, type }) => sum + past(armor, type, damage),
      0,
    ) / locations.length;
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
  if (
    special !== undefined &&
    (hitKind === 'armor-piercing' || hitKind === 'tandem-charge')
  ) {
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

  // One point stays one (:3502-3575).
  const halved = armorHalves(armorType, hitKind);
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
