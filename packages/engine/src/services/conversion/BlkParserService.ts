/**
 * BLK Parser Service
 *
 * Parses MegaMek BLK (Building Block) files into IBlkDocument format.
 * BLK is the primary format for non-mech units in mm-data (13,000+ files).
 *
 * BLK Format:
 * - Comments start with # and are ignored
 * - Tags use XML-like syntax: <TagName>\nvalue\n</TagName>
 * - Multi-line values are supported (equipment lists, fluff text)
 * - Tags are case-sensitive
 */

import type {
  IBlkDocument,
  IBlkParseResult,
} from '../../types/formats/BlkFormat';

import { UnitType } from '../../types/unit/BattleMechInterfaces';
import { parseBlkEngineTag } from './blkEngineIdentity';
import {
  blkArmorRefusedRule,
  blkLineMessage,
  extractBlkSource,
  getBlkString,
  mapBlkUnitType,
  parseBlkEquipmentBlocks,
  parseBlkLineList,
  parseBlkNumber,
  parseBlkWeaponQuirks,
  readBlkIntBlock,
  unknownBlkEquipmentBlockWarnings,
} from './BlkParserService.helpers';

/** The unit types whose unread equipment blocks the parser reports. */
const VEHICLE_TYPES: ReadonlySet<UnitType> = new Set([
  UnitType.VEHICLE,
  UnitType.VTOL,
  UnitType.SUPPORT_VEHICLE,
]);

/**
 * BLK Parser Service
 */
export class BlkParserService {
  /**
   * Parse raw BLK file content into IBlkDocument
   */
  parse(blkContent: string): IBlkParseResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      // Extract tags through the shared source-text boundary.
      const { tags: rawTags, blockLines } = extractBlkSource(blkContent);

      // Get required fields
      const blockVersion = parseBlkNumber(rawTags['BlockVersion']) ?? 1;
      const version = getBlkString(rawTags['Version']) ?? 'MAM0';
      const unitTypeStr = getBlkString(rawTags['UnitType']);

      if (!unitTypeStr) {
        errors.push('Missing required field: UnitType');
        return { success: false, error: { errors, warnings } };
      }

      const mappedUnitType = mapBlkUnitType(unitTypeStr);
      if (!mappedUnitType) {
        errors.push(`Unknown unit type: ${unitTypeStr}`);
        return { success: false, error: { errors, warnings } };
      }

      const name = getBlkString(rawTags['Name']);
      if (!name) {
        errors.push('Missing required field: Name');
        return { success: false, error: { errors, warnings } };
      }

      const model =
        getBlkString(rawTags['Model']) ?? getBlkString(rawTags['model']) ?? '';
      // Tonnage is required for most unit types but absent in Battle Armor,
      // Infantry, gun emplacement and building BLK files.
      // Default to 0 for those types so the document parses successfully.
      const TONLESS_TYPES = new Set([
        'BattleArmor',
        'Infantry',
        'GunEmplacement',
        'BuildingEntity',
      ]);
      const tonnageRaw =
        parseBlkNumber(rawTags['Tonnage']) ??
        parseBlkNumber(rawTags['tonnage']);

      if (tonnageRaw === undefined && !TONLESS_TYPES.has(unitTypeStr)) {
        errors.push('Missing required field: Tonnage');
        return { success: false, error: { errors, warnings } };
      }
      const tonnage = tonnageRaw ?? 0;

      const year = parseBlkNumber(rawTags['year']);
      if (year === undefined) {
        errors.push('Missing required field: year');
        return { success: false, error: { errors, warnings } };
      }

      // MegaMek loads an unreadable armor token with its fill; say so.
      const armorBlock = readBlkIntBlock(
        blockLines['armor'] ?? blockLines['Armor'],
      );
      const armor = armorBlock?.values ?? [];
      const armorBelowZero: string[] = [];
      for (const line of armorBlock?.lines ?? []) {
        if (line.value === undefined)
          warnings.push(
            blkLineMessage(line, blkArmorRefusedRule(mappedUnitType, armor)),
          );
        else if (line.value < 0)
          armorBelowZero.push(
            blkLineMessage(
              line,
              'MegaMek loads negative armor; MekStation refuses armor below 0',
            ),
          );
      }

      // Parse equipment blocks
      const equipmentByLocation = parseBlkEquipmentBlocks(rawTags);
      if (VEHICLE_TYPES.has(mappedUnitType))
        warnings.push(...unknownBlkEquipmentBlockWarnings(rawTags));

      // Build document
      const document: IBlkDocument = {
        blockVersion,
        version,
        unitType: unitTypeStr,
        mappedUnitType,
        name,
        model,
        mulId: parseBlkNumber(rawTags['mul id:']),
        year,
        originalBuildYear: parseBlkNumber(rawTags['originalBuildYear']),
        type: getBlkString(rawTags['type']) ?? 'Unknown',
        role: getBlkString(rawTags['role']),
        motionType: getBlkString(rawTags['motion_type']),
        source: getBlkString(rawTags['source']),
        tonnage,
        cruiseMP: parseBlkNumber(rawTags['cruiseMP']),
        jumpingMP: parseBlkNumber(rawTags['jumpingMP']),
        safeThrust: parseBlkNumber(rawTags['SafeThrust']),
        heatsinks: parseBlkNumber(rawTags['heatsinks']),
        sinkType: parseBlkNumber(rawTags['sink_type']),
        fuel: parseBlkNumber(rawTags['fuel']),
        structuralIntegrity: parseBlkNumber(rawTags['structural_integrity']),
        engineType: parseBlkEngineTag(unitTypeStr, rawTags['engine_type']),
        armorType: parseBlkNumber(rawTags['armor_type']),
        armorTech: parseBlkNumber(rawTags['armor_tech']),
        internalType: parseBlkNumber(rawTags['internal_type']),
        cockpitType: parseBlkNumber(rawTags['cockpit_type']),
        armor,
        barRating: parseBlkNumber(rawTags['barrating']),
        equipmentByLocation,
        // Battle Armor specific
        chassis: getBlkString(rawTags['chassis']),
        trooperCount: parseBlkNumber(rawTags['Trooper Count']),
        weightClass: parseBlkNumber(rawTags['weightclass']),
        // Infantry specific
        squadSize: parseBlkNumber(rawTags['squad_size']),
        squadn: parseBlkNumber(rawTags['squadn']),
        primary: getBlkString(rawTags['Primary']),
        secondary: getBlkString(rawTags['Secondary']),
        secondn: parseBlkNumber(rawTags['secondn']),
        armorKit: getBlkString(rawTags['armorKit']),
        // Capital ship specific
        designType: parseBlkNumber(rawTags['designtype']),
        crew: parseBlkNumber(rawTags['crew']),
        officers: parseBlkNumber(rawTags['officers']),
        gunners: parseBlkNumber(rawTags['gunners']),
        passengers: parseBlkNumber(rawTags['passengers']),
        marines: parseBlkNumber(rawTags['marines']),
        battlearmor: parseBlkNumber(rawTags['battlearmor']),
        otherpassenger: parseBlkNumber(rawTags['otherpassenger']),
        lifeBoat: parseBlkNumber(rawTags['life_boat']),
        escapePod: parseBlkNumber(rawTags['escape_pod']),
        transporters: parseBlkLineList(rawTags['transporters']),
        // Fluff
        overview: getBlkString(rawTags['overview']),
        capabilities: getBlkString(rawTags['capabilities']),
        deployment: getBlkString(rawTags['deployment']),
        history: getBlkString(rawTags['history']),
        manufacturer: getBlkString(rawTags['manufacturer']),
        primaryFactory: getBlkString(rawTags['primaryFactory']),
        // Quirks
        quirks: parseBlkLineList(rawTags['quirks']),
        weaponQuirks: parseBlkWeaponQuirks(
          rawTags['weaponQuirks'] ?? rawTags['weapon_quirks'],
        ),
        // Raw tags for debugging
        rawTags,
      };

      return {
        success: true,
        data: {
          document,
          warnings,
          ...(armorBelowZero.length ? { armorBelowZero } : {}),
        },
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown parse error';
      errors.push(`Parse error: ${message}`);
      return { success: false, error: { errors, warnings } };
    }
  }
}
