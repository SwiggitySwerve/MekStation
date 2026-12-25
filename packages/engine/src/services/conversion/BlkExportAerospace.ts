/**
 * Aerospace Fighter, Conventional Fighter, Fixed-Wing Support, and Small Craft
 * BLK exporter.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:768-775,786-789` (UnitType: FixedWingSupport, ConvFighter, SmallCraft, Aero)
 * - `BLKFile.java:854-957,1039-1041,1060-1072,1285-1287,1307-1318,1371-1373,1487-1489`
 * - `Aero.java:93,106-113,147` (cockpit codes, Fuselage location)
 * - `FixedWingSupport.java:61-64,131-138` (Body location, support vehicle ratings)
 * - `SmallCraft.java:75-78,783-796` (Left Side, Right Side, Hull locations, installed armor weight)
 * - `BLKAeroSpaceFighterFile.java:110-212`, `BLKConvFighterFile.java:95-174`
 * - `BLKFixedWingSupportFile.java:89-175`, `BLKSmallCraftFile.java:102-204`
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import armorOrder from '@/types/formats/blk-aerospace-armor.json';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  resolveFighterArmor,
  resolveSmallCraftArmor,
  resolveSmallCraftArmorTag,
} from '@/utils/construction/aerospace/aerospaceArmorIdentity';
import {
  INVALID_FWS_FUEL_POINTS,
  isFwsFuelPointCount,
} from '@/utils/construction/aerospace/fixedWingSupportInputs';
import {
  FWS_PATCHWORK_UNSUPPORTED_REASON,
  isFwsArmorStatePatchwork,
  isFwsBlkPatchwork,
} from '@/utils/construction/aerospace/fwsArmorIdentity';
import { entryAt } from '@/utils/indexed';

import type { IBlkExportResult } from './BlkExportServiceCore.types';

import {
  readBlkArmorTechLevel,
  readSupportArmorTechLevel,
  readBlkFieldLines,
  readBlkInteger,
} from './blkConstructionFields';
import { blkEngineName } from './blkEngineIdentity';
import {
  FIGHTER_BLOCK_ORDER,
  formatAerospaceEquipmentLine,
  FWS_BLOCK_ORDER,
  getAerospaceArmorAllocation,
  loadedPatchworkArcTechName,
  PATCHWORK_ARC_LABELS,
  resolveAerospaceBlkUnitType,
  resolveAerospaceEquipmentBlock,
  resolveAerospaceStateEngine,
  resolveCockpitCode,
  resolveFwsExportArmor,
  resolvePatchworkArcCode,
  resolveTransporters,
  SMALL_CRAFT_BLOCK_ORDER,
  UNARMORED_FIGHTER_ARCS,
  type ExportableAerospaceUnit,
} from './BlkExportAerospaceHelpers';
import {
  appendAerospaceTrailingMetadataTags,
  resolveAerospaceExportMetadata,
} from './BlkExportAerospaceMetadata';
import {
  extractBlkIdentity,
  isClanChassisIdentity,
  validateBlkLine,
  writeBlkCommonHeader,
} from './BlkExportCommon';
import {
  formatAerospaceArmor,
  formatArmorTechCode,
  formatEngineTypeCode,
} from './BlkExportServiceCore.formatters';
import { tag } from './BlkExportServiceCore.writers';

export type { ExportableAerospaceUnit };

export function exportAerospaceUnit(
  unit: ExportableAerospaceUnit,
): IBlkExportResult {
  const errors: string[] = [];
  const lines: string[] = [];

  try {
    const identity = extractBlkIdentity(unit);
    if (
      identity.techBaseMode === TechBaseMode.MIXED &&
      identity.chassisTechBase === undefined
    ) {
      errors.push(
        'Mixed Tech aerospace BLK export requires explicit chassisTechBase (Inner Sphere or Clan)',
      );
    }
    const isClanChassis = isClanChassisIdentity(identity);
    const blkUnitType = resolveAerospaceBlkUnitType(unit);
    const isSmallCraft = blkUnitType === 'SmallCraft';
    const isFws = blkUnitType === 'FixedWingSupport';
    const nativeDoc =
      'nativeAerospaceConstruction' in unit
        ? unit.nativeAerospaceConstruction
        : undefined;

    const safeThrust =
      'safeThrust' in unit ? unit.safeThrust : unit.movement.safeThrust;
    const fuelPoints = 'fuelPoints' in unit ? unit.fuelPoints : unit.fuel;
    if (isFws && !isFwsFuelPointCount(fuelPoints))
      errors.push(INVALID_FWS_FUEL_POINTS);
    const doubleHeatSinks =
      'doubleHeatSinks' in unit
        ? unit.doubleHeatSinks
        : unit.heatSinkType === 1;
    const armorAllocation = getAerospaceArmorAllocation(unit);

    // Cockpit code (BLKFile.java:895-896; Aero.java:106-109)
    let cockpitCode: string | undefined;
    if (!isSmallCraft && 'cockpitType' in unit && unit.cockpitType) {
      cockpitCode = resolveCockpitCode(unit.cockpitType, errors);
    }

    // Patchwork vs uniform vs BAR armor resolution
    const armorTypeByArc = unit.armorTypeByArc;
    const hasArcTypes =
      armorTypeByArc !== undefined && Object.keys(armorTypeByArc).length > 0;
    const fwsIsPatchwork =
      isFws &&
      (isFwsArmorStatePatchwork({
        armorType: unit.armorType,
        armorTypeByArc,
      }) ||
        (typeof unit.armorType === 'number' &&
          nativeDoc !== undefined &&
          isFwsBlkPatchwork({
            rawTags: nativeDoc.rawTags,
            armorType: nativeDoc.armorType,
          })));
    const liveIsPatchwork =
      typeof unit.armorType === 'number'
        ? unit.armorType === 7
        : unit.armorType === ArmorTypeEnum.PATCHWORK ||
          (hasArcTypes && unit.armorType === ArmorTypeEnum.STANDARD);

    const patchworkTags: string[] = [];
    let armorTypeCode: number | undefined;
    let armorTechLevel: number | undefined;
    let barRating: number | undefined;
    let fwsNativeArmorUnchanged = false;

    if (fwsIsPatchwork) {
      errors.push(FWS_PATCHWORK_UNSUPPORTED_REASON);
    } else if (liveIsPatchwork) {
      if (isSmallCraft) {
        errors.push(
          `Patchwork armor is unsupported for ${blkUnitType} BLK export`,
        );
      } else if (!hasArcTypes || !armorTypeByArc) {
        errors.push(
          'Patchwork aerospace armor export requires per-arc armorTypeByArc codes',
        );
      } else {
        armorTypeCode = 7;
        for (const arcKey of [
          ...armorOrder.fighter,
          ...UNARMORED_FIGHTER_ARCS,
        ]) {
          const label = entryAt(PATCHWORK_ARC_LABELS, arcKey);
          const code = resolvePatchworkArcCode(armorTypeByArc, arcKey, label);
          const unarmored = UNARMORED_FIGHTER_ARCS.includes(arcKey);
          if (unarmored && code === undefined) continue;
          if (code === undefined || !Number.isInteger(code) || code === 7) {
            errors.push(
              `Incomplete patchwork aerospace armor: missing valid code for ${label}`,
            );
            continue;
          }
          patchworkTags.push(tag(`${label}_armor_type`, String(code)));
          const sourceArcCode = readBlkInteger(
            nativeDoc?.rawTags,
            `${label}_armor_type`,
          ).value;
          const sourceArcTech =
            sourceArcCode === code
              ? readBlkFieldLines(nativeDoc?.rawTags, `${label}_armor_tech`)[0]
              : undefined;
          if (sourceArcTech !== undefined) {
            patchworkTags.push(tag(`${label}_armor_tech`, sourceArcTech));
          } else {
            // A Mixed unit has no one side: write what MegaMek would save.
            const chassisName = isClanChassis ? 'Clan' : 'Inner Sphere';
            patchworkTags.push(
              tag(
                `${label}_armor_tech`,
                unarmored || identity.techBaseMode === TechBaseMode.MIXED
                  ? loadedPatchworkArcTechName(code)
                  : chassisName,
              ),
            );
          }
        }
      }
    } else if (isFws) {
      const fwsArmor = resolveFwsExportArmor(unit, nativeDoc, errors);
      armorTypeCode = fwsArmor.armorTypeCode;
      armorTechLevel = fwsArmor.armorTechLevel;
      barRating = fwsArmor.barRating;
      fwsNativeArmorUnchanged = fwsArmor.nativeArmorUnchanged;
    } else if (isSmallCraft) {
      if (typeof unit.armorType === 'number') {
        armorTypeCode = unit.armorType;
      } else if ('smallCraftArmorType' in unit && unit.smallCraftArmorType) {
        const armorSpec = resolveSmallCraftArmorTag(
          unit.smallCraftArmorType,
          unit.armorType,
          unit.smallCraftArmorTechBase,
        );
        if (armorSpec === undefined) {
          errors.push(
            `Unsupported SmallCraft armor type: ${unit.smallCraftArmorType}`,
          );
        } else {
          armorTypeCode = armorSpec.code;
          armorTechLevel = armorSpec.techLevel;
        }
      } else {
        const armorSpec = resolveSmallCraftArmor(unit.armorType, undefined);
        armorTypeCode = armorSpec.code;
        armorTechLevel = armorSpec.techLevel;
      }
    } else if (typeof unit.armorType === 'number') {
      armorTypeCode = unit.armorType;
    } else {
      const armorSpec = resolveFighterArmor(unit.armorType);
      armorTypeCode = armorSpec.code;
      armorTechLevel = armorSpec.techLevel;
    }

    const metadata = resolveAerospaceExportMetadata(
      unit,
      nativeDoc,
      { isFws, isSmallCraft, isClanChassis },
      errors,
    );

    // Equipment validation & grouping
    const blockOrder: readonly string[] = isSmallCraft
      ? SMALL_CRAFT_BLOCK_ORDER
      : isFws
        ? FWS_BLOCK_ORDER
        : FIGHTER_BLOCK_ORDER;
    const locationMap: Record<string, string[]> = {};
    for (const eq of unit.equipment) {
      const block = resolveAerospaceEquipmentBlock(eq.location, blkUnitType);
      if (!block) {
        errors.push(
          `Unsupported ${blkUnitType} equipment location "${eq.location}" for "${eq.name}"`,
        );
        continue;
      }
      const line = formatAerospaceEquipmentLine(eq);
      validateBlkLine(line, `${blkUnitType} equipment`, errors);
      if (!locationMap[block]) locationMap[block] = [];
      locationMap[block].push(line);
    }

    // Transporters
    const transporters = resolveTransporters(unit, nativeDoc, errors);

    if (errors.length > 0) {
      return { success: false, errors };
    }

    // Header
    writeBlkCommonHeader(lines, blkUnitType, identity, { includeRole: true });

    // Motion type (required for SmallCraft: BLKSmallCraftFile.java:110-119)
    const motionType = unit.motionType ?? AerospaceMotionType.AERODYNE;
    if (isSmallCraft || isFws) {
      lines.push(tag('motion_type', motionType));
      lines.push('');
    }

    // Transporters (BLKFile.java:858-878)
    if (transporters.length > 0) {
      lines.push(tag('transporters', transporters.join('\n')));
      lines.push('');
    }

    lines.push(tag('Tonnage', unit.tonnage.toString()));
    lines.push(tag('SafeThrust', safeThrust.toString()));
    if (cockpitCode !== undefined) {
      lines.push(tag('cockpit_type', cockpitCode));
    }
    lines.push('');

    // Engine (BLKSmallCraftFile.java:147-152 ignores engine_type)
    if (!isSmallCraft) {
      if (typeof unit.engineType === 'number') {
        blkEngineName(unit.engineType);
        lines.push(tag('engine_type', String(unit.engineType)));
        const clanEngine = 'clanEngine' in unit ? unit.clanEngine : undefined;
        if (
          clanEngine !== undefined &&
          (unit.engineType === 2 || clanEngine !== isClanChassis)
        ) {
          lines.push(tag('clan_engine', String(clanEngine)));
        }
      } else {
        const effectiveEngine = resolveAerospaceStateEngine(unit);
        lines.push(tag('engine_type', formatEngineTypeCode(effectiveEngine)));
        if (
          effectiveEngine === EngineType.XL_IS ||
          effectiveEngine === EngineType.XL_CLAN
        ) {
          lines.push(
            tag('clan_engine', String(effectiveEngine === EngineType.XL_CLAN)),
          );
        }
      }
      lines.push('');
    }

    lines.push(tag('heatsinks', unit.heatSinks.toString()));
    lines.push(tag('sink_type', doubleHeatSinks ? '1' : '0'));
    lines.push('');

    lines.push(tag('fuel', fuelPoints.toString()));
    // MegaMek writes SI only for small craft and JumpShips (BLKFile.java:1070-1072).
    if (isSmallCraft) {
      lines.push(
        tag('structural_integrity', unit.structuralIntegrity.toString()),
      );
    }
    lines.push('');

    // Armor type, tech, and optional patchwork arc blocks
    lines.push(tag('armor_type', String(armorTypeCode ?? 0)));
    if (liveIsPatchwork) {
      lines.push(...patchworkTags);
    } else {
      const nativeArmorUnchanged = isFws
        ? fwsNativeArmorUnchanged
        : nativeDoc !== undefined &&
          typeof unit.armorType === 'number' &&
          unit.armorType ===
            (isSmallCraft ? (nativeDoc.armorType ?? 0) : nativeDoc.armorType);
      const sourceArmorTech =
        nativeArmorUnchanged && nativeDoc !== undefined
          ? isFws
            ? readSupportArmorTechLevel(nativeDoc.rawTags).value
            : isSmallCraft
              ? readBlkArmorTechLevel(nativeDoc.rawTags, nativeDoc.armorTech)
                  .value
              : readBlkInteger(nativeDoc.rawTags, 'armor_tech_level').value
          : undefined;
      const explicitFwsArmorTech =
        isFws && (armorTechLevel !== undefined || sourceArmorTech !== undefined)
          ? String(armorTechLevel ?? sourceArmorTech)
          : undefined;
      const armorTech =
        explicitFwsArmorTech ??
        (armorTechLevel !== undefined
          ? String(armorTechLevel)
          : sourceArmorTech !== undefined && sourceArmorTech >= 0
            ? String(sourceArmorTech)
            : isSmallCraft && sourceArmorTech !== undefined
              ? formatArmorTechCode(
                  isClanTechLevel(sourceArmorTech)
                    ? TechBase.CLAN
                    : TechBase.INNER_SPHERE,
                )
              : formatArmorTechCode(
                  isClanChassis ? TechBase.CLAN : TechBase.INNER_SPHERE,
                ));
      lines.push(tag('armor_tech', armorTech));
      if (explicitFwsArmorTech !== undefined) {
        lines.push(tag('armor_tech_level', explicitFwsArmorTech));
      }
      if (metadata.armorTechRating !== undefined) {
        lines.push(
          tag('armor_tech_rating', metadata.armorTechRating.toString()),
        );
      }
    }
    lines.push('');

    lines.push(tag('armor', formatAerospaceArmor(armorAllocation)));
    lines.push('');

    // Equipment blocks (preserving Fuselage / Body / Hull / Left Side / Right Side)
    for (const block of blockOrder) {
      const items = locationMap[block];
      if (items && items.length > 0) {
        lines.push(tag(`${block} Equipment`, items.join('\n')));
        lines.push('');
      }
    }

    // Trailing FWS, ConvFighter VSTOL, Omni, and SmallCraft metadata tags
    appendAerospaceTrailingMetadataTags(lines, unit, nativeDoc, metadata, {
      blkUnitType,
      isFws,
      isSmallCraft,
      barRating,
    });

    return {
      success: true,
      content: lines.join('\n'),
      errors,
    };
  } catch (e) {
    errors.push(`Aerospace export error: ${e}`);
    return { success: false, errors };
  }
}
