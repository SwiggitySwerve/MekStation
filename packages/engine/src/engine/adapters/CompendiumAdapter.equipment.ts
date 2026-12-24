/** Mounted equipment and quirks the combat rules read from a unit in battle. */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { ConstructionFacts } from '@/utils/gameplay/gameState/constructionFields';

import { MTF_LOCATION_CODES } from '@/services/conversion/MTFParser.mapping';
import { hydrateCASEProtectionFromFullUnit } from '@/simulation/runner/UnitHydrationCase';
import {
  hydrateActiveProbesFromFullUnit,
  hydrateECMSuitesFromFullUnit,
} from '@/simulation/runner/UnitHydrationElectronics';
import { runnerCriticalLocationFromCatalogLocation } from '@/simulation/runner/UnitHydrationLocations';
import {
  hydrateClawStateFromFullUnit,
  hydrateHasIndustrialTSMFromFullUnit,
  hydrateHasMASCFromFullUnit,
  hydrateHasStealthArmorFromFullUnit,
  hydrateHasSuperchargerFromFullUnit,
  hydrateHasTSMFromFullUnit,
  hydratePartialWingJumpBonusFromFullUnit,
  hydrateTalonStateFromFullUnit,
  hydrateTargetingComputerEquipmentFromFullUnit,
  hydrateUnitQuirksFromFullUnit,
} from '@/simulation/runner/UnitHydrationMovement';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { isPpcWeapon } from '@/utils/gameplay/gameState/switchedEquipmentState';
import { parseNativeWeaponQuirkKey } from '@/utils/serialization/weaponQuirkParsing';

import { recordField } from './CompendiumAdapter.fields';
import { canonicalizeWeaponId } from './CompendiumAdapter.weaponData';

/** The facts that say something: no `false`, `undefined` or empty list. */
function stated(facts: ConstructionFacts): ConstructionFacts {
  return Object.fromEntries(
    Object.entries(facts).filter(
      ([, value]) =>
        value !== undefined &&
        value !== false &&
        !(Array.isArray(value) && value.length === 0),
    ),
  );
}

/**
 * Whether the unit mounts gear of this name: a 'Mech names it in its slots, a
 * vehicle in its equipment.
 */
function mounts(fullUnit: IFullUnit, gear: string): boolean {
  const { equipment, criticalSlots } = fullUnit as Record<string, unknown>;
  const names = [
    ...(Array.isArray(equipment) ? equipment : []).map(
      (entry) => recordField(entry)?.id,
    ),
    ...Object.values(recordField(criticalSlots) ?? {}).flat(),
  ];
  return names.some(
    (name) =>
      typeof name === 'string' &&
      name
        .toLowerCase()
        .replace(/[^a-z]/g, '')
        .includes(gear),
  );
}

/** Equipment any unit family can mount. */
export function unitEquipment(fullUnit: IFullUnit): ConstructionFacts {
  return stated({
    activeProbes: hydrateActiveProbesFromFullUnit(fullUnit),
    hasBlueShield: mounts(fullUnit, 'blueshield'),
    hasRadicalHeatSinks: mounts(fullUnit, 'radicalheatsink'),
    ecmSuites: hydrateECMSuitesFromFullUnit(fullUnit),
    targetingComputerEquipment:
      hydrateTargetingComputerEquipmentFromFullUnit(fullUnit),
    unitQuirks: hydrateUnitQuirksFromFullUnit(fullUnit),
  });
}

/** The catalog says `structure: { type: 'INDUSTRIAL' }`. */
function hasIndustrialStructure(fullUnit: IFullUnit): boolean {
  const { structure } = fullUnit as Record<string, unknown>;
  const type = recordField(structure)?.type ?? structure;
  return typeof type === 'string' && /^industrial/i.test(type);
}

const locationKey = (location: unknown): string =>
  typeof location === 'string'
    ? location.toLowerCase().replace(/[^a-z0-9]/g, '')
    : '';

/** The first PPCs of a location get its capacitors (MekFileParser.java:472-487). */
function capacitorWeaponIds(
  fullUnit: IFullUnit,
  weapons: readonly IWeapon[],
): readonly string[] {
  const { equipment } = fullUnit as Record<string, unknown>;
  const free = weapons.filter(({ name }) => isPpcWeapon(name));
  return (Array.isArray(equipment) ? equipment : []).flatMap((entry) => {
    const mount = recordField(entry);
    if (!/^ppc-?capacitor/i.test(String(mount?.id))) return [];
    const index = free.findIndex(
      (weapon) => locationKey(weapon.location) === locationKey(mount?.location),
    );
    return index < 0 ? [] : free.splice(index, 1).map(({ id }) => id);
  });
}

/** What a combat vehicle or a fighter mounts of the gear a 'Mech also can. */
export function vehicleOrFighterEquipment(
  fullUnit: IFullUnit,
  weapons: readonly IWeapon[],
): ConstructionFacts {
  return stated({
    weaponQuirks: vehicleWeaponQuirks(fullUnit, weapons),
    capacitorWeaponIds: capacitorWeaponIds(fullUnit, weapons),
    hasStealthArmor: hydrateHasStealthArmorFromFullUnit(fullUnit),
    // A VTOL cannot use a supercharger (VTOL.java:700-707).
    hasSupercharger:
      (fullUnit as Record<string, unknown>).motionType !== 'VTOL' &&
      hydrateHasSuperchargerFromFullUnit(fullUnit),
  });
}

/** The catalog's location codes of a combat vehicle. */
const VEHICLE_QUIRK_LOCATIONS: Readonly<Record<string, string>> = {
  FR: VehicleLocation.FRONT,
  LS: VehicleLocation.LEFT,
  RS: VehicleLocation.RIGHT,
  RR: VehicleLocation.REAR,
  TU: VehicleLocation.TURRET,
};

/**
 * A vehicle has no critical slot list to join a quirked mount's slot to a
 * weapon, so the quirked mounts of one name and location go, in slot order, to
 * the guns of that name mounted there. A fighter's weapons have no such
 * location and get none.
 */
function vehicleWeaponQuirks(
  fullUnit: IFullUnit,
  weapons: readonly IWeapon[],
): ConstructionFacts['weaponQuirks'] {
  const byId: Record<string, readonly string[]> = {};
  const mounts = Object.entries(
    recordField((fullUnit as Record<string, unknown>).weaponQuirks) ?? {},
  )
    .flatMap(([key, names]) => {
      const native = parseNativeWeaponQuirkKey(key);
      return native && Array.isArray(names) ? [{ ...native, names }] : [];
    })
    .sort((a, b) => a.slot - b.slot);
  for (const { location, weapon, names } of mounts) {
    const gun = weapons.find(
      (candidate) =>
        !byId[candidate.id] &&
        candidate.vehicleMountLocation === VEHICLE_QUIRK_LOCATIONS[location] &&
        candidate.mountId === canonicalizeWeaponId(weapon),
    );
    if (gun) byId[gun.id] = names.filter((name) => typeof name === 'string');
  }
  return Object.keys(byId).length > 0 ? byId : undefined;
}

/** Equipment only a 'Mech mounts. */
export function mekEquipment(
  fullUnit: IFullUnit,
  manifest: CriticalSlotManifest | undefined,
): ConstructionFacts {
  return stated({
    caseProtection: hydrateCASEProtectionFromFullUnit(fullUnit),
    hasMASC: hydrateHasMASCFromFullUnit(fullUnit),
    hasStealthArmor: hydrateHasStealthArmorFromFullUnit(fullUnit),
    hasSupercharger: hydrateHasSuperchargerFromFullUnit(fullUnit),
    hasTSM: hydrateHasTSMFromFullUnit(fullUnit),
    hasIndustrialTSM: hydrateHasIndustrialTSMFromFullUnit(fullUnit),
    hasIndustrialStructure: hasIndustrialStructure(fullUnit),
    partialWingJumpBonus: hydratePartialWingJumpBonusFromFullUnit(fullUnit),
    weaponQuirks: weaponQuirksById(fullUnit, manifest),
    ...hydrateClawStateFromFullUnit(fullUnit),
    ...hydrateTalonStateFromFullUnit(fullUnit),
  });
}

/**
 * The catalog names a quirked weapon by where its critical slots start
 * ("RT:0:Autocannon/5"); the rules ask by weapon id. The slot's own weapon
 * joins the two.
 */
function weaponQuirksById(
  fullUnit: IFullUnit,
  manifest: CriticalSlotManifest | undefined,
): ConstructionFacts['weaponQuirks'] {
  const byId: Record<string, readonly string[]> = {};
  const quirks = recordField(
    (fullUnit as Record<string, unknown>).weaponQuirks,
  );
  for (const [mount, names] of Object.entries(quirks ?? {})) {
    const native = parseNativeWeaponQuirkKey(mount);
    const location =
      native &&
      runnerCriticalLocationFromCatalogLocation(
        MTF_LOCATION_CODES[native.location] ?? native.location,
      );
    const weaponId = manifest?.[location ?? '']?.find(
      (entry) => entry.slotIndex === Number(native?.slot),
    )?.weaponId;
    if (!weaponId || !Array.isArray(names)) continue;
    byId[weaponId] = names.filter((name) => typeof name === 'string');
  }
  return Object.keys(byId).length > 0 ? byId : undefined;
}
