/** Mounted equipment and quirks the combat rules read from a unit in battle. */

import { z } from 'zod';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';
import type { IMineDispenser } from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { AlteredStructure } from '@/utils/gameplay/damage/structureTypes';
import type { ConstructionFacts } from '@/utils/gameplay/gameState/constructionFields';

import { MTF_LOCATION_CODES } from '@/services/conversion/MTFLocations';
import { mapEngineType } from '@/services/units/unitLoaderService/componentMappers';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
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
import { EngineType } from '@/types/construction/EngineType';
import {
  InternalStructureType,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import {
  getLocationsForConfig,
  MechConfiguration,
} from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums/TechBase';
import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';
import { battleArmorEquipmentBlock } from '@/utils/construction/battlearmor/sourceEquipment';
import { sidedEquipmentId } from '@/utils/construction/contractBVUnitAdapter';
import { unlikeLegsModifier } from '@/utils/construction/frankenMek';
import {
  frankenDonorTypeName,
  frankenLocationKey,
} from '@/utils/construction/structureCalculations';
import { resolveVehicleTechSide } from '@/utils/construction/vehicle/introYear';
import { isEquipmentLocationCode } from '@/utils/equipment/equipmentLocations';
import { isPpcWeapon } from '@/utils/gameplay/gameState/switchedEquipmentState';
import { trooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';
import {
  isMineDispenserName,
  LOADS_PER_DISPENSER,
} from '@/utils/gameplay/minefields/mineDispensers';
import { WEAPON_QUIRK_IDS } from '@/utils/gameplay/quirkModifiers/catalog';
import { getWeaponCoolingHeatModifier } from '@/utils/gameplay/quirkModifiers/weaponQuirks';
import { lightsByItself } from '@/utils/gameplay/searchlights';
import { mountedWeaponQuirks } from '@/utils/serialization/designQuirks';
import { parseNativeWeaponQuirkKey } from '@/utils/serialization/weaponQuirkParsing';

import { mountsGear, recordField } from './CompendiumAdapter.fields';
import { isFullyAmphibious } from './CompendiumAdapter.waterGear';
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
 * Improved Sensors on a Clan unit, or on a mixed one with a Clan chassis,
 * reach a hex farther (MegaMek 48fcb2f64a1b Entity.java:6952-6956).
 */
function hasClanSensors(fullUnit: IFullUnit): boolean {
  const { techBase, componentTechBases } = fullUnit as Record<string, unknown>;
  const clan =
    techBase === 'CLAN' ||
    (techBase === 'MIXED' &&
      recordField(componentTechBases)?.chassis === 'CLAN');
  return (
    clan && hydrateUnitQuirksFromFullUnit(fullUnit).includes('imp_sensors')
  );
}

/**
 * The unit's mine dispensers: a 'Mech names them in its slots, a vehicle and a
 * squad, trooper by trooper, in its equipment.
 */
function mineDispensersOf(fullUnit: IFullUnit): readonly IMineDispenser[] {
  const { equipment, criticalSlots } = fullUnit as Record<string, unknown>;
  const mounts = [
    ...(Array.isArray(equipment) ? equipment : []).map((entry) => {
      const item = recordField(entry);
      const block =
        typeof item?.unitLocation === 'string'
          ? battleArmorEquipmentBlock(item.unitLocation)
          : undefined;
      return [
        block?.kind === 'trooper'
          ? trooperLocation(block.index - 1)
          : item?.location,
        item?.id,
      ];
    }),
    ...Object.entries(recordField(criticalSlots) ?? {}).flatMap(
      ([location, slots]) =>
        (Array.isArray(slots) ? slots : []).map((slot) => [location, slot]),
    ),
  ];
  return mounts.flatMap(([location, name]) =>
    typeof name === 'string' && isMineDispenserName(name)
      ? [
          {
            location: String(location).toLowerCase(),
            loads: LOADS_PER_DISPENSER,
          },
        ]
      : [],
  );
}

/** Equipment any unit family can mount. */
export function unitEquipment(fullUnit: IFullUnit): ConstructionFacts {
  return stated({
    activeProbes: hydrateActiveProbesFromFullUnit(fullUnit),
    mineDispensers: mineDispensersOf(fullUnit),
    hasBlueShield: mountsGear(fullUnit, 'blueshield'),
    hasRadicalHeatSinks: mountsGear(fullUnit, 'radicalheatsink'),
    hasSearchlight:
      !lightsByItself(fullUnit.unitType) && mountsGear(fullUnit, 'searchlight'),
    terrainGear: [
      ...(mountsGear(fullUnit, 'bulldozer') ? ['bulldozer' as const] : []),
      ...(mountsGear(fullUnit, 'bicycle') || mountsGear(fullUnit, 'monocycle')
        ? ['cycle' as const]
        : []),
      ...(isFullyAmphibious(fullUnit) ? ['amphibious' as const] : []),
    ],
    ecmSuites: hydrateECMSuitesFromFullUnit(fullUnit),
    targetingComputerEquipment:
      hydrateTargetingComputerEquipmentFromFullUnit(fullUnit),
    unitQuirks: hydrateUnitQuirksFromFullUnit(fullUnit),
    clanSensors: hasClanSensors(fullUnit) ? true : undefined,
    nonFusionEngine: hasNonFusionEngine(fullUnit) || undefined,
  });
}

/** Every other engine a unit file names burns fuel, splits atoms or is none. */
function hasNonFusionEngine(fullUnit: IFullUnit): boolean {
  const type = recordField((fullUnit as Record<string, unknown>).engine)?.type;
  return (
    typeof type === 'string' &&
    /^(ice|fuel.?cell|fission|battery|none|steam|solar)/i.test(type)
  );
}

/** The catalog says `structure: { type: 'INDUSTRIAL' }`. */
function hasIndustrialStructure(fullUnit: IFullUnit): boolean {
  const { structure } = fullUnit as Record<string, unknown>;
  const type = recordField(structure)?.type ?? structure;
  return typeof type === 'string' && /^industrial/i.test(type);
}

function mechConfigurationOf(fullUnit: IFullUnit): MechConfiguration {
  const { configuration } = fullUnit as Record<string, unknown>;
  return (
    Object.values(MechConfiguration).find((value) => value === configuration) ??
    MechConfiguration.BIPED
  );
}

/** A FrankenMek's locations each have their donor's (Mek.java:1490-1515). */
function structureTypes(
  fullUnit: IFullUnit,
): ConstructionFacts['structureTypeByLocation'] {
  const { structure } = fullUnit as Record<string, unknown>;
  const read = statedStructure.safeParse(
    typeof structure === 'string' ? { type: structure } : structure,
  );
  if (!read.success) return undefined;
  const byLocation: Record<string, AlteredStructure> = {};
  for (const location of getLocationsForConfig(mechConfigurationOf(fullUnit))) {
    const type =
      ALTERED_STRUCTURE[
        mapDonorStructureType(frankenDonorTypeName(read.data, location))
      ];
    const runnerLocation = CATALOG_TO_RUNNER_LOC[frankenLocationKey(location)];
    if (type && runnerLocation) byLocation[runnerLocation] = type;
  }
  return Object.keys(byLocation).length > 0 ? byLocation : undefined;
}

const ALTERED_STRUCTURE: Partial<
  Record<InternalStructureType, AlteredStructure>
> = {
  [InternalStructureType.COMPOSITE]: 'composite',
  [InternalStructureType.REINFORCED]: 'reinforced',
};

/** What a FrankenMek's unlike legs add to its piloting rolls. */
function unlikeLegs(fullUnit: IFullUnit): number | undefined {
  const { structure } = fullUnit as Record<string, unknown>;
  const stated = frankenStructure.safeParse(structure);
  if (!stated.success) return undefined;
  return (
    unlikeLegsModifier(
      stated.data,
      fullUnit.tonnage,
      mechConfigurationOf(fullUnit),
    ) || undefined
  );
}

const statedStructure = z.object({
  type: z.string(),
  typeByLocation: z.record(z.string(), z.string()).optional(),
});

const frankenStructure = statedStructure.extend({
  locationTonnage: z.record(z.string(), z.number()),
});

/** Whether standing up builds no heat: see `standUpHeatCost`. */
function standsWithoutHeat(fullUnit: IFullUnit): boolean {
  const { engine } = fullUnit as Record<string, unknown>;
  const type = mapEngineType(
    String(recordField(engine)?.type),
    TechBase.INNER_SPHERE,
  );
  return (
    hasIndustrialStructure(fullUnit) &&
    (type === EngineType.ICE || type === EngineType.FUEL_CELL)
  );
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
    capacitorWeaponIds: capacitorWeaponIds(fullUnit, weapons),
    hasStealthArmor: hydrateHasStealthArmorFromFullUnit(fullUnit),
    // A VTOL cannot use a supercharger (VTOL.java:700-707).
    hasSupercharger:
      (fullUnit as Record<string, unknown>).motionType !== 'VTOL' &&
      hydrateHasSuperchargerFromFullUnit(fullUnit),
    weaponQuirks: rowWeaponQuirks(fullUnit, weapons),
  });
}

/** Equipment only a 'Mech mounts. */
export function mekEquipment(
  fullUnit: IFullUnit,
  manifest: CriticalSlotManifest | undefined,
): ConstructionFacts {
  const caseProtection = hydrateCASEProtectionFromFullUnit(fullUnit);
  return stated({
    caseProtection,
    // Set to fire only without CASE of any kind (Game.java:1548). An
    // IndustrialMech has a seat only when it mounts one (Mek.java:4695-4703).
    autoEject:
      caseProtection === undefined &&
      (!hasIndustrialStructure(fullUnit) ||
        mountsGear(fullUnit, 'ejectionseat')),
    hasMASC: hydrateHasMASCFromFullUnit(fullUnit),
    hasStealthArmor: hydrateHasStealthArmorFromFullUnit(fullUnit),
    hasSupercharger: hydrateHasSuperchargerFromFullUnit(fullUnit),
    hasTSM: hydrateHasTSMFromFullUnit(fullUnit),
    hasIndustrialTSM: hydrateHasIndustrialTSMFromFullUnit(fullUnit),
    hasIndustrialStructure: hasIndustrialStructure(fullUnit),
    standsWithoutHeat: standsWithoutHeat(fullUnit),
    structureTypeByLocation: structureTypes(fullUnit),
    unlikeLegsModifier: unlikeLegs(fullUnit),
    partialWingJumpBonus: hydratePartialWingJumpBonusFromFullUnit(fullUnit),
    weaponQuirks: weaponQuirksById(fullUnit, mekWeaponAt(manifest)),
    ...hydrateClawStateFromFullUnit(fullUnit),
    ...hydrateTalonStateFromFullUnit(fullUnit),
  });
}

/**
 * A unit file names a quirked weapon by location, slot and weapon
 * ("RT:0:Autocannon/5"); the rules ask by weapon id. `weaponIdAt` says which
 * battle weapon sits in that slot.
 */
function weaponQuirksById(
  fullUnit: IFullUnit,
  weaponIdAt: (
    key: NonNullable<ReturnType<typeof parseNativeWeaponQuirkKey>>,
  ) => string | undefined,
): ConstructionFacts['weaponQuirks'] {
  const byId: Record<string, readonly string[]> = {};
  const quirks = recordField(
    (fullUnit as Record<string, unknown>).weaponQuirks,
  );
  for (const [mount, names] of Object.entries(quirks ?? {})) {
    const native = parseNativeWeaponQuirkKey(mount);
    const weaponId = native && weaponIdAt(native);
    if (!weaponId || !Array.isArray(names)) continue;
    byId[weaponId] = names.filter((name) => typeof name === 'string');
  }
  return Object.keys(byId).length > 0 ? byId : undefined;
}

/** A 'Mech's slot is its critical slot. */
const mekWeaponAt =
  (
    manifest: CriticalSlotManifest | undefined,
  ): Parameters<typeof weaponQuirksById>[1] =>
  ({ location, slot }) => {
    const name = runnerCriticalLocationFromCatalogLocation(
      MTF_LOCATION_CODES[location] ?? location,
    );
    return manifest?.[name ?? '']?.find((entry) => entry.slotIndex === slot)
      ?.weaponId;
  };

const equipmentRow = z.object({
  id: z.string(),
  name: z.string().optional(),
  location: z.string().optional(),
  unitLocation: z.string().optional(),
  isAmmo: z.boolean().optional(),
});

/** Whether a row sits in the location a vehicle, aircraft or squad key names. */
function rowIsIn(
  row: z.infer<typeof equipmentRow>,
  code: string,
  isSquad: boolean,
): boolean {
  if (isSquad) {
    const block = battleArmorEquipmentBlock(row.unitLocation);
    const named = battleArmorEquipmentBlock(code);
    return (
      block?.kind === named?.kind &&
      (block?.kind !== 'trooper' ||
        (named?.kind === 'trooper' && block.index === named.index))
    );
  }
  return isEquipmentLocationCode(code, row.location ?? '');
}

/**
 * On a vehicle, aircraft or squad the slot counts the unit file's equipment of
 * that location, and the row there must be the named weapon (Entity.java
 * `assignWeaponQuirk`). Battle weapons are numbered per weapon in row order; a
 * vehicle's LRT or SRT goes by the id of its own side's launcher.
 * A quirk the family cannot use is left out. Only aerospace fighters and Small
 * Craft keep heat (Entity.java:6046-6047, ConvFighter.java:85). Stable Weapon
 * eases only a ground run (ComputeAbilityMods.java:87-89), which a VTOL, a
 * WiGE (MoveStep.java:2520-2526) and an aircraft do not make.
 */
function rowWeaponQuirks(
  fullUnit: IFullUnit,
  weapons: readonly IWeapon[],
): ConstructionFacts['weaponQuirks'] {
  const { equipment, motionType } = fullUnit as Record<string, unknown>;
  const rows = z.array(equipmentRow).catch([]).parse(equipment);
  const types = (family: keyof typeof UNIT_DEFINITION_FAMILIES) =>
    (UNIT_DEFINITION_FAMILIES[family].unitTypes as readonly string[]).includes(
      fullUnit.unitType,
    );
  const { clan } = resolveVehicleTechSide({
    techBase: fullUnit.techBase ?? '',
  });
  const byId = weaponQuirksById(fullUnit, ({ location, slot, weapon }) => {
    const row = rows.filter((entry) =>
      rowIsIn(entry, location, types('battlearmor')),
    )[slot];
    if (!row || !mountedWeaponQuirks({ [weapon]: [] }, [asMount(row)]))
      return undefined;
    const canonical = canonicalizeWeaponId(row.id);
    const nth = rows
      .slice(0, rows.indexOf(row) + 1)
      .filter(
        (entry) =>
          !entry.isAmmo && canonicalizeWeaponId(entry.id) === canonical,
      ).length;
    const sided = canonicalizeWeaponId(sidedEquipmentId(row.id, clan));
    return [canonical, sided]
      .map((name) => `${fullUnit.id}-${name}-${nth}`)
      .find((id) => weapons.some((candidate) => candidate.id === id));
  });
  const keepsHeat =
    types('aerospace') && !/conventional/i.test(fullUnit.unitType);
  const flies =
    types('aerospace') || motionType === 'VTOL' || motionType === 'WiGE';
  const used = Object.entries(byId ?? {}).flatMap(([id, names]) => {
    const kept = names.filter(
      (name) =>
        (keepsHeat || getWeaponCoolingHeatModifier([name], 2) === 0) &&
        !(flies && name === WEAPON_QUIRK_IDS.STABLE_WEAPON),
    );
    return kept.length > 0 ? [[id, kept] as const] : [];
  });
  return used.length > 0 ? Object.fromEntries(used) : undefined;
}

const asMount = (row: z.infer<typeof equipmentRow>) => ({
  equipmentId: row.id,
  name: row.name ?? row.id,
});

/** The weapon quirks of a battle armor squad, by battle weapon id. */
export function squadEquipment(
  fullUnit: IFullUnit,
  weapons: readonly IWeapon[],
): ConstructionFacts {
  return stated({ weaponQuirks: rowWeaponQuirks(fullUnit, weapons) });
}
