/**
 * The definition fields of an imported DropShip, JumpShip, WarShip or Space
 * Station, in the shape the catalog has. `capitalSourceRules` says what the
 * file states; this reads it from a parsed BLK document.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IDropShip, IWarShip } from '@/types/unit/CapitalShipInterfaces';

import { TechBase } from '@/types/enums/TechBase';
import {
  blkComponentTechBases,
  isClanTechLevel,
  type ContractTechSide,
} from '@/types/formats/ArmorTechSide';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';

import type { IJumpShip } from './handlers/JumpShipUnitHandler.types';
import type { ISpaceStation } from './handlers/SpaceStationUnitHandler.types';

import {
  CAPITAL_DEFAULT_ARMOR_CODE,
  CAPITAL_DESIGN_TYPES,
  capitalArmorLocations,
  capitalCrewBlocks,
  capitalEquipmentBlocks,
  capitalJumpFields,
  capitalMotionType,
  defaultCapitalDesignCode,
  loadedCapitalArmorCode,
  requiredCapitalBlocks,
  type ICapitalBlocks,
} from './capitalSourceRules';
import { catalogEquipmentId } from './catalogEquipmentId';
import { getUnitSourceTechnology } from './handlers/blkUnitTechnology';
import {
  BlkProjectionError,
  findRawTag,
  parseStrictInt,
  resolveContractArmorType,
} from './importBLKDefinition.helpers';

export type CapitalBlkUnit = IDropShip | IJumpShip | IWarShip | ISpaceStation;

/** A block's text, or undefined when the file lacks it or leaves it empty. */
function blockText(document: IBlkDocument, name: string): string | undefined {
  const raw = findRawTag(document.rawTags, name);
  return (Array.isArray(raw) ? raw.join('\n') : raw)?.trim() || undefined;
}

/** A block's non-empty lines. */
function blockLines(document: IBlkDocument, name: string): string[] {
  return (blockText(document, name) ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** A block's number cut towards zero, or undefined when it has none. */
function blockNumber(document: IBlkDocument, name: string): number | undefined {
  const value = Number(blockText(document, name) ?? Number.NaN);
  return Number.isFinite(value) ? Math.trunc(value) : undefined;
}

function capitalBlocks(document: IBlkDocument): ICapitalBlocks {
  return {
    has: (name) => findRawTag(document.rawTags, name) !== undefined,
    required: (name) => {
      const value = blockNumber(document, name);
      if (value === undefined)
        throw new BlkProjectionError(`Missing required BLK block <${name}>`);
      return value;
    },
    optional: (name) => blockNumber(document, name) ?? 0,
  };
}

/**
 * Equipment in the catalog's location order and ids, names as the file writes them.
 * An equipment block the class does not load would be lost, so it is refused.
 */
function projectCapitalEquipment(
  document: IBlkDocument,
  unit: CapitalBlkUnit,
): { id: string; name: string; location: string }[] {
  const blocks = capitalEquipmentBlocks(unit.unitType);
  const known = new Set(blocks.map(([block]) => block.toLowerCase()));
  for (const tag of Object.keys(document.rawTags)) {
    if (!/ equipment$/i.test(tag) || known.has(tag.toLowerCase())) continue;
    if (blockLines(document, tag).length > 0)
      throw new BlkProjectionError(
        `Unsupported ${unit.unitType} equipment location block: ${tag}`,
      );
  }
  return blocks.flatMap(([block, location]) =>
    blockLines(document, block).map((name) => ({
      id: catalogEquipmentId(name),
      name,
      location,
    })),
  );
}

/** The side a file states for its armor (BLKFile.java:1950-1959). */
export function statedArmorSide(
  document: IBlkDocument,
): ContractTechSide | undefined {
  const raw =
    findRawTag(document.rawTags, 'armor_tech_level') ??
    findRawTag(document.rawTags, 'armor_tech');
  if (raw === undefined) return undefined;
  const level = parseStrictInt(raw, 'armor_tech_level', -2, 999);
  return isClanTechLevel(level) ? 'CLAN' : 'INNER_SPHERE';
}

/** The armor code the loader uses (BLKDropshipFile.java:165-173). */
function armorCode(document: IBlkDocument): number {
  const text = blockText(document, 'armor_type');
  const code = loadedCapitalArmorCode(
    text === undefined ? CAPITAL_DEFAULT_ARMOR_CODE : Number(text),
  );
  if (code === undefined)
    throw new BlkProjectionError(`Unsupported capital armor_type: ${text}`);
  return code;
}

/** The diameters of the `grav_decks` block (BLKWarshipFile.java:206-209). */
function statedGravDecks(document: IBlkDocument): number[] {
  return blockLines(document, 'grav_decks').map((line) =>
    parseStrictInt(line, 'grav_decks', 0, 100000),
  );
}

/**
 * The rules level the file states (the handler's binary level loses some), and
 * for Mixed technology the file text and both sides, as the catalog has them.
 */
function technologyFields(
  document: IBlkDocument,
  unit: CapitalBlkUnit,
  code: number,
): Record<string, unknown> {
  const { chassisTechBase, isMixedTech, rulesLevel } =
    getUnitSourceTechnology(unit);
  return {
    rulesLevel: rulesLevel.toUpperCase(),
    ...(isMixedTech && { techBase: 'MIXED', sourceTechType: document.type }),
    ...blkComponentTechBases(
      chassisTechBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
      isMixedTech,
      { stated: statedArmorSide(document), loadedCode: () => code },
    ),
  };
}

export function projectCapitalBlkDefinition(
  document: IBlkDocument,
  unit: CapitalBlkUnit,
): Record<string, unknown> {
  const { unitType } = unit;
  const source = capitalBlocks(document);
  const counts = new Map(
    requiredCapitalBlocks(unitType).map((name) => [
      name,
      source.required(name),
    ]),
  );
  const count = (name: string): number => counts.get(name) ?? 0;
  const safeThrust = count('SafeThrust');

  // BLKDropshipFile.java:115-118.
  const motion = blockText(document, 'motion_type');
  if (unitType === UnitType.DROPSHIP && motion === undefined)
    throw new BlkProjectionError('Missing required BLK block <motion_type>');

  const designCode =
    blockNumber(document, 'designtype') ?? defaultCapitalDesignCode(unitType);
  const designType = CAPITAL_DESIGN_TYPES.get(designCode);
  if (designType === undefined)
    throw new BlkProjectionError(`Unsupported designtype ${designCode}`);

  const code = armorCode(document);
  const locations = capitalArmorLocations(unitType);
  const transporters = [...(document.transporters ?? [])];
  const builtYear = blockNumber(document, 'originalBuildYear');

  return {
    subType: unitType,
    ...technologyFields(document, unit, code),
    motionType: capitalMotionType(unitType, motion),
    designType,
    ...(unitType === UnitType.DROPSHIP && {
      collarType: source.optional('collartype'),
    }),
    movement: { safeThrust, maxThrust: calculateMaxThrust(safeThrust) },
    fuel: count('fuel'),
    structuralIntegrity: count('structural_integrity'),
    // MegaMek gives every capital ship the same engine and reads no engine block.
    engine: { type: 'ICE' },
    heatSinks: {
      type: count('sink_type') === 1 ? 'DOUBLE' : 'SINGLE',
      count: count('heatsinks'),
    },
    armor: {
      type: resolveContractArmorType(code),
      byArc: Object.fromEntries(
        locations.map((location, index) => [location, document.armor[index]]),
      ),
    },
    equipment: projectCapitalEquipment(document, unit),
    crew: count('crew'),
    escapePods: count('escape_pod'),
    lifeBoats: count('life_boat'),
    ...Object.fromEntries(
      capitalCrewBlocks(unitType).map(([name, field]) => [
        field,
        source.optional(name),
      ]),
    ),
    // Bay and quarters lines stay as written; the unit viewer reads them.
    ...(transporters.length > 0 && { transporters }),
    ...(unitType !== UnitType.DROPSHIP &&
      capitalJumpFields(
        source,
        unitType,
        () => statedGravDecks(document),
        transporters,
      )),
    ...(builtYear !== undefined && { originalBuildYear: builtYear }),
  };
}
