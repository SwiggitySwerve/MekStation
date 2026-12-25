/**
 * Which quirks the customizer offers each family but infantry, and the weapons
 * of a BattleMech, a vehicle and an aircraft: those that do something here and
 * that MegaMek 48fcb2f64 allows (Quirks.java:220-367,
 * WeaponQuirks.java:123-228). A unit file keeps whatever quirks it came with.
 */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { MechLocation } from '@/types/construction';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { EquipmentCategory } from '@/types/equipment';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hasNativeWeaponBVFlag } from '@/utils/construction/equipmentBV/nativeWeaponFlags';
import { requiresExternalAmmunition } from '@/utils/equipment/ammunitionCompatibility';
import {
  findQuirk,
  QUIRK_CATALOG,
  WEAPON_QUIRK_IDS,
  type IQuirkCatalogEntry,
} from '@/utils/gameplay/quirkModifiers';
import { isTAG } from '@/utils/gameplay/specialWeaponMechanics/defensiveSystems';

type QuirkCarrier = Pick<
  UnitState,
  'configuration' | 'tonnage' | 'isOmni' | 'equipment' | 'armActuators'
>;

const AIRCRAFT_ONLY = ['atmo_flyer', 'atmo_instability'];

const IMPROVED_TARGETING = [
  'improved_targeting_short',
  'improved_targeting_medium',
  'improved_targeting_long',
];

const POOR_AIM = [
  'poor_targeting_short',
  'poor_targeting_medium',
  'poor_targeting_long',
  'sensor_ghosts',
];

const TARGETING = [...IMPROVED_TARGETING, ...POOR_AIM];

/** Both add to the critical rolls against the unit, but not an aircraft. */
const CRITICAL = ['poor_work', 'prototype'];

/**
 * A combat vehicle's quirks that our battle or campaign applies to it, out of
 * MegaMek's list for tanks (Quirks.java:276-309). Its hard_pilot, low_profile
 * and good_rep act only on other unit types here.
 */
const VEHICLE_QUIRKS = [
  ...TARGETING,
  ...CRITICAL,
  'anti_air',
  'battle_computer',
  'difficult_maintain',
  'easy_maintain',
  'obsolete',
  'poor_performance',
];

/**
 * The same for fighters and small craft (Quirks.java:323-356). Life support,
 * piloting, workmanship, prototype and good_rep quirks change nothing for an
 * aircraft here.
 */
const AIRCRAFT_QUIRKS = [
  ...TARGETING,
  ...AIRCRAFT_ONLY,
  'combat_computer',
  'cramped_cockpit',
  'difficult_maintain',
  'easy_maintain',
  'no_eject',
  'obsolete',
  'poor_performance',
  'rugged_1',
  'rugged_2',
];

/**
 * The same for battle armor (Quirks.java:311-321). Its reputation, piloting,
 * sealing, workmanship and prototype quirks are left to the file.
 */
const BATTLE_ARMOR_QUIRKS = [
  ...POOR_AIM,
  'difficult_maintain',
  'easy_maintain',
  'obsolete',
  'rugged_1',
  'rugged_2',
];

/**
 * The same for ProtoMechs (Quirks.java:358-367). No campaign takes one, so the
 * upkeep and reputation quirks do nothing for it.
 */
const PROTOMECH_QUIRKS = [...POOR_AIM, ...CRITICAL];

/** Quirks a unit cannot have together. */
const EXCLUDES: Readonly<Record<string, readonly string[]>> = {
  variable_range_targeting: IMPROVED_TARGETING,
  ...Object.fromEntries(
    IMPROVED_TARGETING.map((id) => [id, ['variable_range_targeting']]),
  ),
  overhead_arms: ['low_arms'],
};

const isQuad = (unit: QuirkCarrier): boolean =>
  unit.configuration === MechConfiguration.QUAD ||
  unit.configuration === MechConfiguration.QUADVEE;

type Arm = MechLocation.LEFT_ARM | MechLocation.RIGHT_ARM;

/** A battle fist needs a hand; a barrel fist a lower arm without one. */
function takesFist(unit: QuirkCarrier, arm: Arm, battle: boolean): boolean {
  if (isQuad(unit)) return false;
  const { hand, lowerArm } = unit.armActuators?.[arm] ?? {
    hand: true,
    lowerArm: true,
  };
  return battle ? hand : lowerArm && !hand;
}

function allowedOnUnit(id: string, unit: QuirkCarrier): boolean {
  switch (id) {
    case 'battle_fists_la':
      return takesFist(unit, MechLocation.LEFT_ARM, true);
    case 'battle_fists_ra':
      return takesFist(unit, MechLocation.RIGHT_ARM, true);
    case 'barrel_fists_la':
      return takesFist(unit, MechLocation.LEFT_ARM, false);
    case 'barrel_fists_ra':
      return takesFist(unit, MechLocation.RIGHT_ARM, false);
    case 'oversized':
      return unit.tonnage >= 60;
    // Only a four-legged 'Mech turns a mount all round (Quirks.java:266-267).
    case 'directional_torso_mount_360':
      return isQuad(unit);
    case 'overhead_arms':
      return (
        !isQuad(unit) &&
        (unit.isOmni ||
          unit.equipment.some(
            (mount) =>
              (mount.location === MechLocation.LEFT_ARM ||
                mount.location === MechLocation.RIGHT_ARM) &&
              hasNativeWeaponBVFlag(mount.equipmentId, 'directFire') === true,
          ))
      );
    default:
      return !AIRCRAFT_ONLY.includes(id);
  }
}

const WEAPON_CATEGORIES: readonly EquipmentCategory[] = [
  EquipmentCategory.ENERGY_WEAPON,
  EquipmentCategory.BALLISTIC_WEAPON,
  EquipmentCategory.MISSILE_WEAPON,
  EquipmentCategory.ARTILLERY,
  EquipmentCategory.PHYSICAL_WEAPON,
];

type Weapon = Pick<IMountedEquipmentInstance, 'equipmentId' | 'category'>;

/** A TAG is a weapon that the catalog files under electronics. */
export const takesWeaponQuirks = ({ category, equipmentId }: Weapon): boolean =>
  WEAPON_CATEGORIES.includes(category) || isTAG(equipmentId);

/** Fed from a bin or, like a rocket launcher, holding its own missiles. */
function usesAmmunition(weapon: Weapon): boolean {
  if (weapon.category === EquipmentCategory.MISSILE_WEAPON) return true;
  const catalog = getEquipmentLookupService();
  const item = catalog.getById(weapon.equipmentId);
  return (
    item !== undefined &&
    requiresExternalAmmunition(item, catalog.getAllEquipment())
  );
}

function allowedOnWeapon(
  id: string,
  unit: QuirkCarrier,
  weapon: IMountedEquipmentInstance,
): boolean {
  if (id === 'direct_torso_mount_quad' && !isQuad(unit)) return false;
  if (id.startsWith('direct_torso_mount'))
    return (
      weapon.category !== EquipmentCategory.PHYSICAL_WEAPON &&
      !/heavy\s*gauss/i.test(weapon.name)
    );
  if (id.endsWith('_cooling')) return weapon.heat > 0;
  // WeaponQuirks.java:144-151: only a weapon with ammunition has a feed.
  if (id === WEAPON_QUIRK_IDS.AMMO_FEED_PROBLEMS || id === 'static_feed')
    return usesAmmunition(weapon);
  return true;
}

function offered(
  present: readonly string[],
  allowed: (entry: IQuirkCatalogEntry) => boolean,
): IQuirkCatalogEntry[] {
  const held = new Set(present.map((id) => findQuirk(id)?.id));
  return Object.values(QUIRK_CATALOG)
    .filter(
      (entry) =>
        entry.pipelines.length > 0 &&
        !held.has(entry.id) &&
        !EXCLUDES[entry.id]?.some((other) => held.has(other)) &&
        allowed(entry),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The quirks the player may add to the unit, by name. */
export function offeredUnitQuirks(
  unit: QuirkCarrier,
  present: readonly string[],
): IQuirkCatalogEntry[] {
  return offered(
    present,
    ({ id, category }) => category !== 'weapon' && allowedOnUnit(id, unit),
  );
}

/** The quirks the player may add to one of its weapons, by name. */
export function offeredWeaponQuirks(
  unit: QuirkCarrier,
  weapon: IMountedEquipmentInstance,
  present: readonly string[],
): IQuirkCatalogEntry[] {
  return offered(
    present,
    ({ id, category }) =>
      category === 'weapon' && allowedOnWeapon(id, unit, weapon),
  );
}

/** The quirks the player may add to a combat vehicle, by name. */
export function offeredVehicleQuirks(
  present: readonly string[],
): IQuirkCatalogEntry[] {
  return offered(present, ({ id }) => VEHICLE_QUIRKS.includes(id));
}

/** The quirks the player may add to a fighter or small craft, by name. */
export function offeredAerospaceQuirks(
  unitType: UnitType,
  present: readonly string[],
): IQuirkCatalogEntry[] {
  return offered(
    present,
    ({ id }) =>
      AIRCRAFT_QUIRKS.includes(id) &&
      // A conventional fighter keeps no heat for the computer to sink.
      (id !== 'combat_computer' || unitType !== UnitType.CONVENTIONAL_FIGHTER),
  );
}

/** The quirks the player may add to a battle armor squad, by name. */
export function offeredBattleArmorQuirks(
  present: readonly string[],
): IQuirkCatalogEntry[] {
  return offered(present, ({ id }) => BATTLE_ARMOR_QUIRKS.includes(id));
}

/** The quirks the player may add to a ProtoMech, by name. */
export function offeredProtoMechQuirks(
  present: readonly string[],
): IQuirkCatalogEntry[] {
  return offered(present, ({ id }) => PROTOMECH_QUIRKS.includes(id));
}

/** Weapon quirks that change a to-hit roll of any family's weapon. */
const AIMING_WEAPON_QUIRKS: readonly string[] = [
  WEAPON_QUIRK_IDS.ACCURATE,
  WEAPON_QUIRK_IDS.INACCURATE,
  WEAPON_QUIRK_IDS.MISREPAIRED,
  WEAPON_QUIRK_IDS.MISREPLACED,
];

const COOLING_WEAPON_QUIRKS: readonly string[] = [
  WEAPON_QUIRK_IDS.IMPROVED_COOLING,
  WEAPON_QUIRK_IDS.POOR_COOLING,
  WEAPON_QUIRK_IDS.NO_COOLING,
];

/**
 * The quirks the player may add to a weapon of a vehicle or aircraft: those
 * MegaMek allows (WeaponQuirks.java:123-228) that a battle here applies. A
 * vehicle keeps no weapon heat (:171-174) and a VTOL or WiGE makes no ground
 * run for Stable Weapon. An aircraft takes neither Stable Weapon (:213-217)
 * nor a jam roll here; only one that keeps heat cools a weapon.
 */
export function offeredCarriedWeaponQuirks(
  unit: { readonly unitType: UnitType; readonly motionType?: string },
  weapon: Weapon & { readonly heat: number },
  present: readonly string[],
): IQuirkCatalogEntry[] {
  const aircraft =
    unit.unitType === UnitType.AEROSPACE ||
    unit.unitType === UnitType.CONVENTIONAL_FIGHTER ||
    unit.unitType === UnitType.SMALL_CRAFT;
  const cools =
    aircraft &&
    unit.unitType !== UnitType.CONVENTIONAL_FIGHTER &&
    weapon.heat > 0;
  const runs =
    !aircraft &&
    unit.motionType !== GroundMotionType.VTOL &&
    unit.motionType !== GroundMotionType.WIGE;
  const jams = !aircraft && usesAmmunition(weapon);
  return offered(
    present,
    ({ id }) =>
      AIMING_WEAPON_QUIRKS.includes(id) ||
      (cools && COOLING_WEAPON_QUIRKS.includes(id)) ||
      (runs && id === WEAPON_QUIRK_IDS.STABLE_WEAPON) ||
      (jams && id === WEAPON_QUIRK_IDS.AMMO_FEED_PROBLEMS),
  );
}
