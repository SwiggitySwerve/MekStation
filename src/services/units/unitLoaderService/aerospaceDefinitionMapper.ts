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
  AerospaceState,
  IAerospaceArmorAllocation,
  aerospaceEngineRatingForDesign,
  aerospaceEngineTypeForEngine,
  aerospaceHeatSinkPool,
  createDefaultAerospaceState,
  createEmptyAerospaceArmorAllocation,
} from '@/stores/aerospaceState';
import {
  distinctBarMaterial,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import {
  AerospaceCockpitType,
  IAerospaceMountedEquipment,
} from '@/types/unit/AerospaceInterfaces';
import { aerospaceEditorSchema } from '@/types/unit/AerospaceSerialization';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { usesSmallCraftStandardArmor } from '@/utils/construction/aerospace/aerospaceArmorIdentity';
import {
  computeInstalledAerospaceArmorTonnage,
  resolveAerospaceReopenPaidArmorTonnage,
} from '@/utils/construction/aerospace/aerospacePaidArmorIdentity';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import { mapAerospaceTransporterBays } from '@/utils/construction/aerospace/editorMassMappings';
import { reconcileFwsEditorFuel } from '@/utils/construction/aerospace/fixedWingSupportEditorFuel';
import {
  INVALID_FWS_FUEL_POINTS,
  isFwsFuelPointCount,
} from '@/utils/construction/aerospace/fixedWingSupportInputs';
import { FUEL_POINTS_PER_TON } from '@/utils/construction/aerospace/fuelCalculations';
import { getFwsArmorEditorFigures } from '@/utils/construction/aerospace/fwsEditorArmor';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import type { UnitDefinitionForFamily } from './definitionTypes';

import {
  isFwsSideDependentArmorTag,
  mapAerospaceArmorType,
  mapAerospaceSourceFacts,
  mapFwsArmorType,
  resolveAerospaceEngineTechBase,
} from './aerospaceDefinitionMapper.helpers';
import {
  mapEngineType,
  mapUnitPublication,
  mapTechBase,
  mapUnitTechBaseIdentity,
  resolveDefinitionComponentTechBase,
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
  const subType = definitionSubType(definition);
  const extension = definition.aerospaceEditor;
  // A native support subtype wins over a missing or stale legacy editor flag.
  const editor =
    extension === undefined
      ? undefined
      : aerospaceEditorSchema.parse(
          subType === 'FixedWingSupport' &&
            extension &&
            typeof extension === 'object' &&
            !Array.isArray(extension)
            ? { ...extension, isFixedWingSupport: true }
            : extension,
        );
  const {
    mounts: _mounts,
    weightClass: _ignoredWeightClass,
    engineRating: _ignoredEngineRating,
    ...editorState
  } = editor ?? {};
  if (!SUPPORTED_SUBTYPES.has(subType)) {
    throw new UnsupportedUnitConfigurationError(
      `The aerospace editor cannot load ${subType} definitions`,
    );
  }
  const isSmallCraft = subType === 'SmallCraft';
  const isConventional = subType !== 'AerospaceFighter' && !isSmallCraft;
  const isFixedWingSupport = subType === 'FixedWingSupport';
  const effectiveFws =
    isFixedWingSupport || editor?.isFixedWingSupport === true;
  const chassis = definition.chassis ?? '';
  const model = definition.model ?? '';
  const tonnage = definition.tonnage ?? 0;
  const techBase = mapTechBase(definition.techBase ?? 'INNER_SPHERE');
  const techBaseIdentity = mapUnitTechBaseIdentity('aerospace', definition);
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
  const engineType = engineTypeName
    ? mapEngineType(
        engineTypeName,
        resolveAerospaceEngineTechBase(
          definition,
          techBase,
          techBaseIdentity.chassisTechBase,
        ),
      )
    : base.engineType;
  const aerospaceEngineType = engineTypeName
    ? aerospaceEngineTypeForEngine(engineType)
    : base.aerospaceEngineType;
  const safeThrust = Number(definition.movement?.safeThrust ?? 0);
  if (effectiveFws && !isFwsFuelPointCount(definition.fuel)) {
    throw new UnsupportedUnitConfigurationError(INVALID_FWS_FUEL_POINTS);
  }
  const fuelPoints = definition.fuel ?? 0;
  const heatSinks = definition.heatSinks?.count ?? 0;
  const doubleHeatSinks = definition.heatSinks?.type.startsWith('DOUBLE');
  const statedArmorTech = resolveDefinitionComponentTechBase(
    definition,
    'armor',
  );
  if (
    effectiveFws &&
    statedArmorTech === undefined &&
    editor === undefined &&
    techBaseIdentity.chassisTechBase === undefined &&
    isFwsSideDependentArmorTag(definition.armor?.type)
  ) {
    throw new UnsupportedUnitConfigurationError(
      `The aerospace editor cannot open this Mixed Tech Fixed-Wing Support unit: its ${definition.armor!.type.toLowerCase().replace(/_/g, ' ')} armor technology is unknown (Inner Sphere or Clan).`,
    );
  }
  // Stated component armor tech wins; saved editor records carry side-explicit
  // tags (FERRO_FIBROUS = IS, FERRO_FIBROUS_CLAN = Clan).
  const armorTechBase =
    statedArmorTech ??
    (editor ? techBase : (techBaseIdentity.chassisTechBase ?? techBase));
  const armorType = effectiveFws
    ? mapFwsArmorType(definition.armor?.type, armorTechBase)
    : mapAerospaceArmorType(definition.armor?.type, armorTechBase);
  const armorAllocation = mapArmorAllocation(
    definition.armor?.byArc,
    isSmallCraft,
  );
  const armorPoints = Object.values(armorAllocation).reduce((a, b) => a + b, 0);
  const motionType =
    definition.motionType === 'SPHEROID'
      ? AerospaceMotionType.SPHEROID
      : AerospaceMotionType.AERODYNE;
  const cockpitType =
    COCKPIT_BY_CONTRACT[definition.cockpit ?? 'STANDARD'] ??
    AerospaceCockpitType.STANDARD;
  const structuralIntegrity = aerospaceStructuralIntegrity({
    aerospaceSubType: base.aerospaceSubType,
    isFixedWingSupport,
    tonnage,
    safeThrust,
    structuralIntegrity: Number(definition.structuralIntegrity ?? 0),
  });
  const sourceFacts = mapAerospaceSourceFacts(definition, {
    isFixedWingSupport: effectiveFws,
    isConventional,
    isSmallCraft,
    hasEditor: editor !== undefined,
  });
  const barRating = definition.armor?.barRating;
  const isFwsBarArmor = effectiveFws && definition.armor?.type === 'BAR';
  const fwsBarMaterial =
    isFwsBarArmor && definition.armor !== undefined
      ? resolveBarMaterialRating(definition.armor)
      : undefined;
  const smallCraftArmorType = isSmallCraft ? definition.armor?.type : undefined;
  const smallCraftArmorTechBase =
    usesSmallCraftStandardArmor(smallCraftArmorType) &&
    definition.componentTechBases?.armor !== undefined
      ? statedArmorTech
      : undefined;
  const installedArmorTonnage = computeInstalledAerospaceArmorTonnage({
    aerospaceSubType: base.aerospaceSubType,
    isFixedWingSupport: effectiveFws,
    tonnage,
    techBase,
    chassisTechBase: techBaseIdentity.chassisTechBase,
    motionType,
    structuralIntegrity,
    armorType,
    smallCraftArmorType,
    smallCraftArmorTechBase,
    armorTypeByArc: definition.armor?.typeByArc,
    armorPoints,
  });
  const armorTonnage =
    resolveAerospaceReopenPaidArmorTonnage(definition.armor, {
      isSmallCraft,
      isFixedWingSupport: effectiveFws,
      armorType,
      armorTypeByArc: definition.armor?.typeByArc,
      barRating,
      barMaterialRating: definition.armor?.barMaterialRating,
    }) ?? installedArmorTonnage;
  const createdAt = session.createdAt ?? base.createdAt;

  const weightClass = getAerospaceWeightClass(tonnage, {
    unitType: base.unitType,
    subType: base.aerospaceSubType,
    isFixedWingSupport: effectiveFws,
  });

  const state: AerospaceState = {
    ...base,
    chassis,
    model,
    mulId: String(definition.mulId ?? -1),
    ...mapUnitPublication(definition, base.year),
    isFixedWingSupport,
    ...sourceFacts,
    motionType,
    isOmni: definition.isOmni ?? false,
    engineType,
    aerospaceEngineType,
    // Derive from current design inputs (TestAero.java:369-388; Engine.java:601-604)
    // so pre-Phase-2 editor snapshots heal stale engine ratings on reopen.
    engineRating:
      (editor === undefined ? definition.engine?.rating : undefined) ??
      aerospaceEngineRatingForDesign({
        aerospaceSubType: base.aerospaceSubType,
        isFixedWingSupport: effectiveFws,
        tonnage,
        safeThrust,
        cockpitType,
      }),
    safeThrust,
    maxThrust: Number(
      definition.movement?.maxThrust ?? calculateMaxThrust(safeThrust),
    ),
    fuelTons: effectiveFws
      ? undefined
      : fuelPoints / FUEL_POINTS_PER_TON[aerospaceEngineType],
    fuelPoints,
    structuralIntegrity,
    cockpitType,
    heatSinks,
    heatSinkPool: aerospaceHeatSinkPool(heatSinks, doubleHeatSinks ?? false),
    doubleHeatSinks: doubleHeatSinks ?? false,
    armorType,
    ...(isSmallCraft ? { smallCraftArmorType } : {}),
    ...(smallCraftArmorTechBase === undefined
      ? {}
      : { smallCraftArmorTechBase }),
    armorTypeByArc: definition.armor?.typeByArc
      ? { ...definition.armor.typeByArc }
      : undefined,
    ...(effectiveFws ? { usesBarArmor: isFwsBarArmor } : {}),
    barRating,
    ...distinctBarMaterial(fwsBarMaterial, barRating),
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
    bays: mapAerospaceTransporterBays(sourceFacts.transporters),
    ...(editor
      ? {
          ...editorState,
          // Preserve omission on a new fighter. Native support subtypes were
          // normalized before validating the saved extension above.
          isFixedWingSupport: editor.isFixedWingSupport,
          bays: editor.bays?.map((bay) => ({
            ...bay,
            doors: bay.doors ?? NaN,
          })),
        }
      : {}),
    weightClass,
    equipment: mapEquipment(definition, isSmallCraft, editor),
    ...techBaseIdentity,
    isModified: false,
    createdAt,
    lastModifiedAt: createdAt,
  };
  if (!effectiveFws) return state;
  // Installed armor is the opening budget only when no authored budget exists.
  // Missing BAR tech leaves it unpriced until the editor has the actual rating.
  return {
    ...state,
    armorTonnage:
      editor?.armorTonnage ??
      getFwsArmorEditorFigures(state).installedTonnage ??
      0,
    ...reconcileFwsEditorFuel(state),
  };
}
