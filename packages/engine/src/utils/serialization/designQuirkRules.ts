/**
 * Which quirks the customizer offers a BattleMech and its weapons, a combat
 * vehicle and an aircraft: those that do something and that MegaMek 48fcb2f64
 * allows (Quirks.java:220-356, WeaponQuirks.java:123-228). A unit file keeps
 * whatever quirks it came with.
 */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { MechLocation } from '@/types/construction';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hasNativeWeaponBVFlag } from '@/utils/construction/equipmentBV/nativeWeaponFlags';
import { requiresExternalAmmunition } from '@/utils/equipment/ammunitionCompatibility';
import {
  findQuirk,
  QUIRK_CATALOG,
  WEAPON_QUIRK_IDS,
  type IQuirkCatalogEntry,
} from '@/utils/gameplay/quirkModifiers';

type QuirkCarrier = Pick<
  UnitState,
  'configuration' | 'tonnage' | 'isOmni' | 'equipment' | 'armActuators'
>;

/** These need a year or a location, which the customizer cannot give them. */
const NEEDS_DETAIL = ['obsolete', 'directional_torso_mount_360'];

const AIRCRAFT_ONLY = ['atmo_flyer', 'atmo_instability'];

const IMPROVED_TARGETING = [
  'improved_targeting_short',
  'improved_targeting_medium',
  'improved_targeting_long',
];

const TARGETING = [
  ...IMPROVED_TARGETING,
  'poor_targeting_short',
  'poor_targeting_medium',
  'poor_targeting_long',
  'sensor_ghosts',
];

/**
 * A combat vehicle's quirks that our battle or campaign applies to it, out of
 * MegaMek's list for tanks (Quirks.java:276-309). Its hard_pilot, prototype,
 * low_profile and good_rep act only on other unit types here.
 */
const VEHICLE_QUIRKS = [
  ...TARGETING,
  'anti_air',
  'battle_computer',
  'difficult_maintain',
  'easy_maintain',
  'poor_performance',
];

/**
 * The same for fighters and small craft (Quirks.java:323-356). Life support,
 * piloting, prototype and good_rep quirks change nothing for an aircraft here.
 */
const AIRCRAFT_QUIRKS = [
  ...TARGETING,
  ...AIRCRAFT_ONLY,
  'combat_computer',
  'cramped_cockpit',
  'difficult_maintain',
  'easy_maintain',
  'no_eject',
  'poor_performance',
  'rugged_1',
  'rugged_2',
];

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

/** Fed from a bin or, like a rocket launcher, holding its own missiles. */
function usesAmmunition(weapon: IMountedEquipmentInstance): boolean {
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
        !NEEDS_DETAIL.includes(entry.id) &&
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
