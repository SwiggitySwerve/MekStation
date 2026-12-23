import { resolveCatalogDamage } from '@/services/equipment/catalogWeaponDamage';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { IAmmunition, WeaponCategory } from '@/types/equipment';
import {
  IRecordSheetEquipment,
  LOCATION_ABBREVIATIONS,
} from '@/types/printing';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';

import type { IUnitConfig } from './types';

import {
  getDamageCode,
  formatMissileDamage,
  lookupAmmoShots,
  lookupWeapon,
} from './equipmentUtils';

/**
 * Combat-relevant equipment that should appear in inventory (with [E] damage code)
 */
const COMBAT_EQUIPMENT = [
  'Targeting Computer',
  'C3 Master Computer',
  'C3 Slave',
  'C3i Computer',
  'TAG',
  'Light TAG',
  'Guardian ECM',
  'Angel ECM',
  'ECM Suite',
  'BAP',
  'Beagle Active Probe',
  'Bloodhound Active Probe',
  'AMS',
  'Anti-Missile System',
  'Laser AMS',
];

type UnitEquipment = IUnitConfig['equipment'][number];
type WeaponLookupResult = NonNullable<ReturnType<typeof lookupWeapon>>;

export function extractEquipment(
  unit: IUnitConfig,
): readonly IRecordSheetEquipment[] {
  const lookup = getEquipmentLookupService();
  const allWeapons = lookup.getAllWeapons();
  const allAmmunition = lookup.getAllAmmunition();
  return unit.equipment.flatMap((eq) => {
    const identified = catalogWeapon(allWeapons, eq);
    if (!identified && !isCombatRecordSheetEquipment(eq)) return [];
    return [
      mapCombatEquipment(
        eq,
        identified ?? lookupWeapon(allWeapons, eq.name, eq.id),
        allAmmunition,
      ),
    ];
  });
}

/**
 * The weapon a mount's catalog identity names. Names stay a fallback for
 * callers without one. Ammunition can share its launcher's id;
 * mapCombatEquipment prints it as ammunition regardless.
 */
function catalogWeapon(
  weapons: readonly WeaponLookupResult[],
  eq: UnitEquipment,
): WeaponLookupResult | undefined {
  if (!eq.equipmentId) return undefined;
  const entryId = getEquipmentEntry(eq.equipmentId)?.id;
  return (
    weapons.find((weapon) => weapon.id === eq.equipmentId) ??
    (entryId ? weapons.find((weapon) => weapon.id === entryId) : undefined)
  );
}

function isCombatRecordSheetEquipment(eq: UnitEquipment): boolean {
  if (eq.isWeapon || eq.isAmmo) return true;
  if (eq.ranges && (eq.ranges.short || eq.ranges.medium || eq.ranges.long)) {
    return true;
  }

  return isKnownCombatEquipment(eq.name);
}

function isKnownCombatEquipment(name: string): boolean {
  const lowerName = name.toLowerCase();
  return COMBAT_EQUIPMENT.some((ce) => lowerName.includes(ce.toLowerCase()));
}

export function mapCombatEquipment(
  eq: UnitEquipment,
  weaponData: WeaponLookupResult | undefined,
  allAmmunition: readonly IAmmunition[],
): IRecordSheetEquipment {
  if (eq.isAmmo) return mapAmmoEquipment(eq, allAmmunition);

  if (weaponData) {
    return mapWeaponEquipment(eq, weaponData);
  }

  if (isKnownCombatEquipment(eq.name)) {
    return mapNamedCombatEquipment(eq);
  }

  return mapFallbackCombatEquipment(eq);
}

function locationAbbr(location: string): string {
  if (!location || location === 'Unassigned') return '—';
  return LOCATION_ABBREVIATIONS[location as MechLocation] || location;
}

function mapWeaponEquipment(
  eq: UnitEquipment,
  weaponData: WeaponLookupResult,
): IRecordSheetEquipment {
  const damageCode = getDamageCode(weaponData.category);
  // Only a printed 0 is replaced; "2/missile" stays as the sheet shows it.
  const damage =
    weaponData.damage === 0
      ? resolveCatalogDamage(0, weaponData.id)
      : weaponData.damage;
  const isMissile = weaponData.category === WeaponCategory.MISSILE;
  const formattedDamage = isMissile
    ? formatMissileDamage(eq.name, damage)
    : String(damage);

  return {
    id: eq.id,
    name: eq.name,
    location: eq.location,
    locationAbbr: locationAbbr(eq.location),
    heat: weaponData.heat,
    damage: formattedDamage,
    damageCode,
    minimum: weaponData.ranges?.minimum ?? 0,
    short: weaponData.ranges?.short ?? '-',
    medium: weaponData.ranges?.medium ?? '-',
    long: weaponData.ranges?.long ?? '-',
    quantity: 1,
    isWeapon: true,
    isAmmo: false,
    ammoCount: undefined,
  };
}

function mapNamedCombatEquipment(eq: UnitEquipment): IRecordSheetEquipment {
  return {
    id: eq.id,
    name: eq.name,
    location: eq.location,
    locationAbbr: locationAbbr(eq.location),
    heat: '-',
    damage: '-',
    damageCode: '[E]',
    minimum: '-',
    short: '-',
    medium: '-',
    long: '-',
    quantity: 1,
    isWeapon: false,
    isAmmo: false,
    isEquipment: true,
    ammoCount: undefined,
  };
}

function mapAmmoEquipment(
  eq: UnitEquipment,
  allAmmunition: readonly IAmmunition[],
): IRecordSheetEquipment {
  const fallback = mapFallbackCombatEquipment(eq);
  return {
    ...fallback,
    ammoCount: eq.ammoCount ?? lookupAmmoShots(allAmmunition, eq.name, eq.id),
  };
}

function mapFallbackCombatEquipment(eq: UnitEquipment): IRecordSheetEquipment {
  return {
    id: eq.id,
    name: eq.name,
    location: eq.location,
    locationAbbr: locationAbbr(eq.location),
    heat: eq.heat || 0,
    damage: eq.damage || '-',
    minimum: eq.ranges?.minimum || 0,
    short: eq.ranges?.short || '-',
    medium: eq.ranges?.medium || '-',
    long: eq.ranges?.long || '-',
    quantity: 1,
    isWeapon: eq.isWeapon || false,
    isAmmo: eq.isAmmo || false,
    ammoCount: eq.ammoCount,
  };
}
