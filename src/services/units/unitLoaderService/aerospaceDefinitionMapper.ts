/**
 * Aerospace definition to editor state.
 *
 * Maps a validated aerospace definition, from
 * loadUnitDefinition('aerospace', id), to the existing AerospaceState for
 * aerospace fighters, conventional fighters, FixedWingSupport and small craft.
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/aerospace-unit-system/spec.md
 */

import { aerospaceStructuralIntegrity } from '@/services/conversion/BlkParserService.helpers';
import {
  DEFAULT_CAPITAL_TRANSPORT_BAY_RULES,
  parseCapitalTransporterString,
  type ITransportBayTypeRule,
} from '@/services/units/handlers/transportBayParsing';
import {
  AerospaceState,
  IAerospaceArmorAllocation,
  aerospaceHeatSinkPool,
  createDefaultAerospaceState,
  createEmptyAerospaceArmorAllocation,
} from '@/stores/aerospaceState';
import { getArmorDefinition } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  IAerospaceMountedEquipment,
} from '@/types/unit/AerospaceInterfaces';
import { aerospaceEditorSchema } from '@/types/unit/AerospaceSerialization';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BayType, ITransportBay } from '@/types/unit/CapitalShipInterfaces';
import { smallCraftArmorWeight } from '@/utils/construction/aerospace/armor';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import { FUEL_POINTS_PER_TON } from '@/utils/construction/aerospace/fuelCalculations';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import type { UnitDefinitionForFamily } from './definitionTypes';

import {
  mapArmorType,
  mapEngineType,
  mapRulesLevel,
  mapTechBase,
  mapUnitTechBaseIdentity,
} from './componentMappers';
import { UnsupportedUnitConfigurationError } from './movementConfiguration';

export type AerospaceDefinition = UnitDefinitionForFamily<'aerospace'>;

const SUPPORTED_SUBTYPES = new Set([
  'AerospaceFighter',
  'ConventionalFighter',
  'FixedWingSupport',
  'SmallCraft',
]);

/**
 * Small craft locations under their Aero names (SmallCraft.java:75-78): the
 * sides are the wing locations, and the internal "Hull" is the fuselage.
 */
const SMALL_CRAFT_LOCATIONS: Readonly<Record<string, AerospaceLocation>> = {
  LEFT_SIDE: AerospaceLocation.LEFT_WING,
  RIGHT_SIDE: AerospaceLocation.RIGHT_WING,
  HULL: AerospaceLocation.FUSELAGE,
};

/** Inverse of mapArc, retaining the small-craft contract's side/hull names. */
export function aerospaceContractArc(
  location: AerospaceLocation,
  smallCraft: boolean,
): string {
  const key = Object.entries({
    ...AerospaceLocation,
    ...(smallCraft ? SMALL_CRAFT_LOCATIONS : {}),
  })
    .filter(([, value]) => value === location)
    .at(-1)?.[0];
  if (!key) throw new TypeError(`Unknown aerospace location: ${location}`);
  return key;
}

/** The converter keeps BLK's "(R) " rear-mount prefix in name and id. */
const REAR_PREFIX = '(R) ';

/** Small craft carry infantry and battle armor bays the capital rules miss. */
const SMALL_CRAFT_BAY_RULES: readonly ITransportBayTypeRule[] = [
  { tokens: ['battlearmor'], type: BayType.BATTLE_ARMOR },
  { tokens: ['infantry', 'troopspace'], type: BayType.INFANTRY },
  ...DEFAULT_CAPITAL_TRANSPORT_BAY_RULES,
];

/**
 * Contract engine type to the construction engine type. LIGHT, XXL and
 * FISSION have no construction equivalent; they use the fusion fuel rate,
 * and engineType keeps the exact type.
 */
const AEROSPACE_ENGINE_BY_CONTRACT: Readonly<
  Record<string, AerospaceEngineType>
> = {
  FUSION: AerospaceEngineType.FUSION,
  XL: AerospaceEngineType.XL,
  CLAN_XL: AerospaceEngineType.XL,
  COMPACT: AerospaceEngineType.COMPACT_FUSION,
  ICE: AerospaceEngineType.ICE,
  FUEL_CELL: AerospaceEngineType.FUEL_CELL,
};

const COCKPIT_BY_CONTRACT: Readonly<Record<string, AerospaceCockpitType>> = {
  STANDARD: AerospaceCockpitType.STANDARD,
  SMALL: AerospaceCockpitType.SMALL,
  PRIMITIVE: AerospaceCockpitType.PRIMITIVE,
  COMMAND_CONSOLE: AerospaceCockpitType.COMMAND_CONSOLE,
};

/** Converter arc keys are the AerospaceLocation member names. */
function mapArc(key: string, isSmallCraft: boolean): AerospaceLocation {
  const location =
    (isSmallCraft ? SMALL_CRAFT_LOCATIONS[key] : undefined) ??
    AerospaceLocation[key as keyof typeof AerospaceLocation];
  if (!location) {
    throw new UnsupportedUnitConfigurationError(
      `The aerospace editor cannot open units with equipment or armor in the ${key.toLowerCase().replace(/_/g, ' ')} location yet.`,
    );
  }
  return location;
}

function mapArmorAllocation(
  byArc: Readonly<Record<string, number>> = {},
  isSmallCraft: boolean,
): IAerospaceArmorAllocation {
  const allocation = createEmptyAerospaceArmorAllocation();
  for (const [arc, points] of Object.entries(byArc)) {
    allocation[mapArc(arc, isSmallCraft)] = points;
  }
  return allocation;
}

function mapEquipment(
  definition: AerospaceDefinition,
  isSmallCraft: boolean,
  editor?: ReturnType<typeof aerospaceEditorSchema.parse>,
): IAerospaceMountedEquipment[] {
  if (editor && editor.mounts.length !== (definition.equipment ?? []).length)
    throw new TypeError(
      'Saved aerospace mount count differs from its contract',
    );
  const externalLinks = new Set(
    editor?.mounts.map((mount) => mount.linkedAmmoId),
  );
  const ids = (definition.equipment ?? []).map((_, index) => {
    let id = `mount-${index}`;
    while (externalLinks.has(id)) id += '-';
    return id;
  });
  return (definition.equipment ?? []).map((item, index) => {
    const saved = editor?.mounts[index];
    if (
      saved?.linkedAmmoIndex !== undefined &&
      saved.linkedAmmoIndex >= (definition.equipment ?? []).length
    )
      throw new TypeError('Saved aerospace ammunition target is missing');
    const sourceName = item.name ?? item.id;
    const prefixed = sourceName.startsWith(REAR_PREFIX);
    return {
      id: ids[index],
      equipmentId: !saved && prefixed ? item.id.replace(/^r-/, '') : item.id,
      name:
        saved?.name ??
        (prefixed ? sourceName.slice(REAR_PREFIX.length) : sourceName),
      location: mapArc(item.location, isSmallCraft),
      ...(saved
        ? {
            isRearMounted: saved.isRearMounted,
            linkedAmmoId:
              saved.linkedAmmoIndex === undefined
                ? saved.linkedAmmoId
                : ids[saved.linkedAmmoIndex],
          }
        : item.isRearMounted || prefixed
          ? { isRearMounted: true }
          : {}),
    };
  });
}

/** Transport bays; quarters lines are crew and passengers, not bays. */
function mapBays(transporters: readonly string[] = []): ITransportBay[] {
  return transporters
    .filter((line) => !line.split(':')[0].toLowerCase().includes('quarters'))
    .flatMap(
      (line, index) =>
        parseCapitalTransporterString(line, index + 1, SMALL_CRAFT_BAY_RULES) ??
        [],
    );
}

/** Definition subtype; older definitions only carry the unit type. */
function definitionSubType(definition: AerospaceDefinition): string {
  if (typeof definition.subType === 'string') return definition.subType;
  return definition.unitType === 'Aerospace'
    ? 'AerospaceFighter'
    : definition.unitType.replace(/\s/g, '');
}

export function mapAerospaceDefinitionToState(
  definition: AerospaceDefinition,
  session: { readonly id?: string; readonly createdAt?: number } = {},
): AerospaceState {
  const editor =
    definition.aerospaceEditor === undefined
      ? undefined
      : aerospaceEditorSchema.parse(definition.aerospaceEditor);
  const {
    mounts: _mounts,
    weightClass: _ignoredWeightClass,
    ...editorState
  } = editor ?? {};
  const subType = definitionSubType(definition);
  if (!SUPPORTED_SUBTYPES.has(subType)) {
    throw new UnsupportedUnitConfigurationError(
      `The aerospace editor cannot load ${subType} definitions`,
    );
  }
  const isSmallCraft = subType === 'SmallCraft';
  const isConventional = subType !== 'AerospaceFighter' && !isSmallCraft;
  const isFixedWingSupport = subType === 'FixedWingSupport';
  const chassis = definition.chassis ?? '';
  const model = definition.model ?? '';
  const tonnage = definition.tonnage ?? 0;
  const techBase = mapTechBase(definition.techBase ?? 'INNER_SPHERE');
  const base = createDefaultAerospaceState({
    id: session.id,
    name: `${chassis} ${model}`.trim(),
    tonnage,
    techBase,
    isConventional,
    isSmallCraft,
    isFixedWingSupport,
  });

  // Small craft ICE is a runtime placeholder (SmallCraft.java:128-130), not a
  // construction engine, so they keep the default engine.
  const engineTypeName = isSmallCraft
    ? undefined
    : (definition.engine?.type ?? 'FUSION');
  const aerospaceEngineType = engineTypeName
    ? (AEROSPACE_ENGINE_BY_CONTRACT[engineTypeName] ??
      AerospaceEngineType.FUSION)
    : base.aerospaceEngineType;
  const safeThrust = Number(definition.movement?.safeThrust ?? 0);
  const fuelPoints = definition.fuel ?? 0;
  const heatSinks = definition.heatSinks?.count ?? 0;
  const doubleHeatSinks = definition.heatSinks?.type.startsWith('DOUBLE');
  const armorType = mapArmorType(
    definition.armor?.type ?? 'STANDARD',
    techBase,
  );
  const armorAllocation = mapArmorAllocation(
    definition.armor?.byArc,
    isSmallCraft,
  );
  const armorPoints = Object.values(armorAllocation).reduce((a, b) => a + b, 0);
  const pointsPerTon = getArmorDefinition(armorType)?.pointsPerTon ?? 16;
  const motionType =
    definition.motionType === 'SPHEROID'
      ? AerospaceMotionType.SPHEROID
      : AerospaceMotionType.AERODYNE;
  const structuralIntegrity = aerospaceStructuralIntegrity({
    aerospaceSubType: base.aerospaceSubType,
    isFixedWingSupport,
    tonnage,
    safeThrust,
    structuralIntegrity: Number(definition.structuralIntegrity ?? 0),
  });
  const smallCraftArmorType = isSmallCraft ? definition.armor?.type : undefined;
  const armorTonnage = isSmallCraft
    ? smallCraftArmorWeight(
        {
          tonnage,
          techBase,
          armorType,
          smallCraftArmorType,
          motionType,
          structuralIntegrity,
        },
        armorPoints,
      )
    : Math.ceil((armorPoints / pointsPerTon) * 2) / 2;
  const createdAt = session.createdAt ?? base.createdAt;

  const resolvedIsFixedWingSupport = editor
    ? editor.isFixedWingSupport
    : isFixedWingSupport;
  const weightClass = getAerospaceWeightClass(tonnage, {
    unitType: base.unitType,
    subType: base.aerospaceSubType,
    isFixedWingSupport: resolvedIsFixedWingSupport,
  });

  return {
    ...base,
    chassis,
    model,
    mulId: String(definition.mulId ?? -1),
    year: definition.year ?? base.year,
    rulesLevel: mapRulesLevel(definition.rulesLevel ?? 'STANDARD'),
    isFixedWingSupport,
    ...(isFixedWingSupport
      ? {
          structuralTechRating: definition.structuralTechRating,
          engineTechRating: definition.engineTechRating,
        }
      : {}),
    motionType,
    isOmni: definition.isOmni ?? false,
    engineType: engineTypeName
      ? mapEngineType(engineTypeName, techBase)
      : base.engineType,
    aerospaceEngineType,
    engineRating: definition.engine?.rating ?? tonnage * safeThrust,
    safeThrust,
    maxThrust: Number(
      definition.movement?.maxThrust ?? calculateMaxThrust(safeThrust),
    ),
    fuelTons: fuelPoints / FUEL_POINTS_PER_TON[aerospaceEngineType],
    fuelPoints,
    structuralIntegrity,
    cockpitType:
      COCKPIT_BY_CONTRACT[definition.cockpit ?? 'STANDARD'] ??
      AerospaceCockpitType.STANDARD,
    heatSinks,
    heatSinkPool: aerospaceHeatSinkPool(heatSinks, doubleHeatSinks ?? false),
    doubleHeatSinks: doubleHeatSinks ?? false,
    armorType,
    ...(isSmallCraft ? { smallCraftArmorType } : {}),
    armorTypeByArc: definition.armor?.typeByArc
      ? { ...definition.armor.typeByArc }
      : undefined,
    barRating: definition.armor?.barRating,
    armorTonnage,
    armorAllocation,
    hasBombBay: definition.hasBombBay === true,
    bombCapacity: Number(definition.bombCapacity ?? 0),
    crew: isSmallCraft
      ? makeSmallCraftCrew(
          Number(definition.crew ?? 0),
          Number(definition.passengers ?? 0),
          Number(definition.marines ?? 0),
        )
      : null,
    bays: mapBays(definition.transporters),
    ...(editor
      ? {
          ...editorState,
          isFixedWingSupport: editor.isFixedWingSupport,
          bays: editor.bays?.map((bay) => ({
            ...bay,
            doors: bay.doors ?? NaN,
          })),
        }
      : {}),
    weightClass,
    equipment: mapEquipment(definition, isSmallCraft, editor),
    ...mapUnitTechBaseIdentity('aerospace', definition),
    isModified: false,
    createdAt,
    lastModifiedAt: createdAt,
  };
}
