import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  IAerospace,
  IConventionalFighter,
  ISmallCraft,
} from '@/types/unit/AerospaceInterfaces';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';
import type { IGunEmplacement } from '@/types/unit/GunEmplacementInterfaces';
import type {
  IBattleArmor,
  IInfantry,
  IProtoMech,
} from '@/types/unit/PersonnelInterfaces';
import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { IUnitTypeHandler } from '@/types/unit/UnitTypeHandler';
import type {
  ISupportVehicle,
  IVehicle,
  IVTOL,
} from '@/types/unit/VehicleInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { TechBase } from '@/types/enums/TechBase';
import { blkComponentTechBases } from '@/types/formats/ArmorTechSide';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { battleArmorArmManipulators } from '@/utils/construction/battlearmor/manipulators';

import type { importMTFDefinition } from './importMTFDefinition';

import { createAerospaceHandler } from './handlers/AerospaceUnitHandler';
import { createBattleArmorHandler } from './handlers/BattleArmorUnitHandler';
import { getUnitSourceTechnology } from './handlers/blkUnitTechnology';
import { createConventionalFighterHandler } from './handlers/ConventionalFighterUnitHandler';
import { createDropShipHandler } from './handlers/DropShipUnitHandler';
import { FixedWingSupportUnitHandler } from './handlers/FixedWingSupportUnitHandler';
import { createGunEmplacementHandler } from './handlers/GunEmplacementUnitHandler';
import { createInfantryHandler } from './handlers/InfantryUnitHandler';
import { createJumpShipHandler } from './handlers/JumpShipUnitHandler';
import { createProtoMechHandler } from './handlers/ProtoMechUnitHandler';
import { createSmallCraftHandler } from './handlers/SmallCraftUnitHandler';
import { createSpaceStationHandler } from './handlers/SpaceStationUnitHandler';
import { createSupportVehicleHandler } from './handlers/SupportVehicleUnitHandler';
import { createVehicleHandler } from './handlers/VehicleUnitHandler';
import { createVTOLHandler } from './handlers/VTOLUnitHandler';
import { createWarShipHandler } from './handlers/WarShipUnitHandler';
import { projectAerospaceBlkDefinition } from './importBLKDefinition.aerospace';
import {
  projectCapitalBlkDefinition,
  type CapitalBlkUnit,
  statedArmorSide,
} from './importBLKDefinition.capital';
import { BlkProjectionError } from './importBLKDefinition.helpers';
import {
  projectInfantryBlkDefinition,
  projectProtoMechBlkDefinition,
} from './importBLKDefinition.smallUnits';
import { projectVehicleBlkDefinition } from './importBLKDefinition.vehicles';
import { projectBattleArmorDefinition } from './unitLoaderService/battleArmorDefinitionProjection';
import { loadUnitDefinition } from './unitLoaderService/loadUnitDefinition';

type SupportedBlkUnit =
  | IInfantry
  | IBattleArmor
  | IProtoMech
  | IVehicle
  | IVTOL
  | ISupportVehicle
  | IAerospace
  | IConventionalFighter
  | ISmallCraft
  | CapitalBlkUnit
  | IGunEmplacement;

function projectSupportedBlkUnit(
  document: IBlkDocument,
  unit: SupportedBlkUnit,
): {
  readonly family: UnitFamily;
  readonly fields: Record<string, unknown>;
} {
  switch (unit.unitType) {
    case UnitType.GUN_EMPLACEMENT:
      return {
        family: 'gunemplacements',
        fields: { isTurret: unit.isTurret, equipment: unit.equipment },
      };
    case UnitType.BATTLE_ARMOR:
      return {
        family: 'battlearmor',
        fields: {
          ...projectBattleArmorDefinition({
            ...unit,
            weightClass: unit.baWeightClass,
            groundMP: unit.movement.groundMP,
            clanChassis: isClanSourceChassis(document.type ?? ''),
            isExoskeleton: Boolean(unit.isExoskeleton),
            clanExoWithoutHarJel: Boolean(unit.clanExoWithoutHarJel),
          }),
          // Internal names, as the catalog carries them; editor types are lossy.
          manipulators: battleArmorArmManipulators(unit.equipment),
        },
      };
    case UnitType.INFANTRY:
      return {
        family: 'infantry',
        fields: projectInfantryBlkDefinition(document, unit),
      };
    case UnitType.PROTOMECH:
      return {
        family: 'protomechs',
        fields: projectProtoMechBlkDefinition(document, unit),
      };
    case UnitType.AEROSPACE:
    case UnitType.CONVENTIONAL_FIGHTER:
    case UnitType.SMALL_CRAFT:
      return {
        family: 'aerospace',
        fields: projectAerospaceBlkDefinition(document, unit),
      };
    case UnitType.VEHICLE:
    case UnitType.VTOL:
    case UnitType.SUPPORT_VEHICLE:
      return {
        family: 'vehicles',
        fields: projectVehicleBlkDefinition(document, unit),
      };
    case UnitType.DROPSHIP:
    case UnitType.JUMPSHIP:
    case UnitType.WARSHIP:
    case UnitType.SPACE_STATION:
      return {
        family: 'capital',
        fields: projectCapitalBlkDefinition(document, unit),
      };
  }
}

function parseWithDiagnostics<T extends IBaseUnit>(
  document: IBlkDocument,
  handler: IUnitTypeHandler<T>,
) {
  const result = handler.parse(document);
  return result.success
    ? {
        success: true as const,
        data: {
          ...result.data,
          diagnostics: handler.validate(result.data.unit),
        },
      }
    : result;
}

function parseSupportedDocument(document: IBlkDocument) {
  switch (document.mappedUnitType) {
    case UnitType.GUN_EMPLACEMENT:
      return parseWithDiagnostics(document, createGunEmplacementHandler());
    case UnitType.INFANTRY:
      return parseWithDiagnostics(document, createInfantryHandler());
    case UnitType.BATTLE_ARMOR:
      return parseWithDiagnostics(document, createBattleArmorHandler());
    case UnitType.PROTOMECH:
      return parseWithDiagnostics(document, createProtoMechHandler());
    case UnitType.VEHICLE:
      return parseWithDiagnostics(document, createVehicleHandler());
    case UnitType.VTOL:
      return parseWithDiagnostics(document, createVTOLHandler());
    case UnitType.SUPPORT_VEHICLE:
      return parseWithDiagnostics(document, createSupportVehicleHandler());
    case UnitType.AEROSPACE:
      return parseWithDiagnostics(document, createAerospaceHandler());
    case UnitType.CONVENTIONAL_FIGHTER: {
      const fixedWingSupport = new FixedWingSupportUnitHandler();
      return parseWithDiagnostics(
        document,
        fixedWingSupport.canHandle(document)
          ? fixedWingSupport
          : createConventionalFighterHandler(),
      );
    }
    case UnitType.SMALL_CRAFT:
      return parseWithDiagnostics(document, createSmallCraftHandler());
    case UnitType.DROPSHIP:
      return parseWithDiagnostics(document, createDropShipHandler());
    case UnitType.JUMPSHIP:
      return parseWithDiagnostics(document, createJumpShipHandler());
    case UnitType.WARSHIP:
      return parseWithDiagnostics(document, createWarShipHandler());
    case UnitType.SPACE_STATION:
      return parseWithDiagnostics(document, createSpaceStationHandler());
    default:
      return undefined;
  }
}

/** Every mapped type that parseSupportedDocument refuses, with its next step. */
function unsupportedBlkTypeMessage(document: IBlkDocument): string {
  const refused = `Unsupported BLK unit type ${document.unitType}.`;
  switch (document.mappedUnitType) {
    case UnitType.BATTLEMECH:
    case UnitType.INDUSTRIALMECH:
      return `${refused} Mek designs use MTF files; choose the unit's .mtf file.`;
    default:
      return `${refused} BLK import accepts ProtoMechs, combat and support vehicles, VTOLs, aerospace and conventional fighters, small craft, DropShips, JumpShips, WarShips, Space Stations, Battle Armor, infantry and gun emplacements.`;
  }
}

/**
 * A Mixed design keeps that label, its chassis side and, for a vehicle or
 * fighter, one armor side (BLKFile.java:1950-1990), as the catalog has them.
 * Capital ships state theirs with their own fields.
 */
function mixedTechnologyFields(
  document: IBlkDocument,
  unit: Parameters<typeof getUnitSourceTechnology>[0],
  family: UnitFamily,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const { isMixedTech, chassisTechBase } = getUnitSourceTechnology(unit);
  if (!isMixedTech || family === 'capital') return {};
  // Battle armor says it with `clanChassis`, infantry with the chassis alone.
  if (family !== 'vehicles' && family !== 'aerospace')
    return { techBase: 'MIXED' };
  const chassis = chassisTechBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE';
  const armor = fields.armor as { readonly type?: string } | undefined;
  return {
    techBase: 'MIXED',
    ...blkComponentTechBases(
      chassis,
      true,
      // Patchwork armor has one side per location, so the unit has no single one.
      armor?.type === 'PATCHWORK'
        ? undefined
        : { stated: statedArmorSide(document), loadedCode: () => undefined },
    ),
  };
}

/** Source/handler snapshots retain facts absent from the shared definition shape. */
export async function importBLKDefinition(
  sourceText: unknown,
): ReturnType<typeof importMTFDefinition> {
  const fail = (
    message: string,
    validationErrors: readonly string[] = [],
    warnings: readonly string[] = [],
  ) => ({
    success: false as const,
    error: { message, validationErrors, warnings },
  });
  if (typeof sourceText !== 'string' || !sourceText.trim())
    return fail('Missing or invalid field: sourceText');
  const parsed = new BlkParserService().parse(sourceText);
  if (!parsed.success)
    return fail(
      'BLK source parsing failed',
      parsed.error.errors,
      parsed.error.warnings,
    );
  const { document } = parsed.data;
  const result = parseSupportedDocument(document);
  if (!result) return fail(unsupportedBlkTypeMessage(document));
  if (!result.success)
    return fail(
      `${document.unitType} source loading failed`,
      result.error.errors,
      [...parsed.data.warnings, ...result.error.warnings],
    );
  const { unit, diagnostics } = result.data;
  const warnings = [...parsed.data.warnings, ...result.data.warnings];
  // MegaMek loads negative armor; the unit contract needs 0 or more. Name the
  // line here, before the contract's location-only message (BlkParser.RULES.md).
  if (unit.unitType !== UnitType.INFANTRY && parsed.data.armorBelowZero)
    return fail(parsed.data.armorBelowZero.join('\n'), [], warnings);

  let family: UnitFamily;
  let familyFields: Record<string, unknown>;
  try {
    const projected = projectSupportedBlkUnit(document, unit);
    family = projected.family;
    familyFields = projected.fields;
  } catch (error) {
    if (error instanceof BlkProjectionError || error instanceof TypeError) {
      return fail(
        `${document.unitType} source loading failed`,
        [error.message],
        warnings,
      );
    }
    throw error;
  }

  const definition = {
    id: unit.id,
    family,
    unitType: unit.unitType,
    chassis: document.name,
    model: document.model,
    year: document.year,
    era: unit.era,
    tonnage: unit.tonnage,
    weightClass: unit.weightClass,
    ...(document.mulId === undefined ? {} : { mulId: document.mulId }),
    ...(document.role === undefined ? {} : { role: document.role }),
    ...(document.source === undefined ? {} : { source: document.source }),
    techBase: Object.entries(TechBase).find(
      ([, value]) => value === unit.techBase,
    )?.[0],
    // As the file states it: `unit.rulesLevel` has no Unofficial, and some
    // families replace Experimental there.
    rulesLevel: getUnitSourceTechnology(unit).rulesLevel.toUpperCase(),
    isValid: unit.isValid,
    validationErrors: unit.validationErrors,
    ...familyFields,
    ...mixedTechnologyFields(document, unit, family, familyFields),
    ...(document.quirks === undefined ? {} : { quirks: document.quirks }),
    ...(document.weaponQuirks === undefined
      ? {}
      : { weaponQuirks: document.weaponQuirks }),
    blkSource: {
      text: sourceText,
      document,
      handlerUnit: unit,
      diagnostics,
      warnings,
    },
  };
  const loaded = await loadUnitDefinition(
    { read: async () => definition },
    { source: 'custom', family, id: unit.id },
  );
  if (!loaded.success)
    return fail(
      loaded.error,
      loaded.issues?.map((issue) => `${issue.path}: ${issue.message}`),
      warnings,
    );
  return { success: true, data: { definition: loaded.definition, warnings } };
}
