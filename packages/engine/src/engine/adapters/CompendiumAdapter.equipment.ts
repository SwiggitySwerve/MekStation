/** Mounted equipment and quirks the combat rules read from a unit in battle. */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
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
import { parseNativeWeaponQuirkKey } from '@/utils/serialization/weaponQuirkParsing';

import { recordField } from './CompendiumAdapter.fields';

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

/** A 'Mech names the damper in its slots, a vehicle in its equipment. */
function hasBlueShield(fullUnit: IFullUnit): boolean {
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
        .includes('blueshield'),
  );
}

/** Equipment any unit family can mount. */
export function unitEquipment(fullUnit: IFullUnit): ConstructionFacts {
  return stated({
    activeProbes: hydrateActiveProbesFromFullUnit(fullUnit),
    hasBlueShield: hasBlueShield(fullUnit),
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

/** What a combat vehicle or a fighter mounts of the gear a 'Mech also can. */
export function vehicleOrFighterEquipment(
  fullUnit: IFullUnit,
): ConstructionFacts {
  return stated({
    hasStealthArmor: hydrateHasStealthArmorFromFullUnit(fullUnit),
    // A VTOL cannot use a supercharger (VTOL.java:700-707).
    hasSupercharger:
      (fullUnit as Record<string, unknown>).motionType !== 'VTOL' &&
      hydrateHasSuperchargerFromFullUnit(fullUnit),
  });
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
