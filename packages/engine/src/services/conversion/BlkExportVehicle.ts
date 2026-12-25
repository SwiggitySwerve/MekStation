/**
 * Vehicle, VTOL, and Support Vehicle BLK exporter.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:760-767,782-783` (UnitType: LargeSupportTank, SupportTank, SupportVTOL, VTOL, Tank)
 * - `BLKFile.java:858-878,910-965,1060-1068,1272-1305` (transporters, engine, armor, BAR, tech ratings, omni, allowances, flags)
 * - `BLKFile.java:1487-1510` (equipment line qualifiers: (R), (ST), (PT), :OMNI)
 * - `BLKTankFile.java:94-123,181-255` (superheavy 6-side, dual turret Rear Turret / Front Turret)
 * - `BLKVTOLFile.java:127-196`, `BLKSupportVTOLFile.java:119-190` (Rotor & chin Turret)
 * - `BLKSupportTankFile.java:96-188`, `BLKLargeSupportTankFile.java:96-185`
 * - `EquipmentType.java:128-145` (BAR 2-10 codes 43-51; structure codes)
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import {
  barRatingFromArmorCode,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  BLK_DUAL_TURRET_ARMOR_LOCATIONS,
  BLK_SUPERHEAVY_ARMOR_LOCATIONS,
  BLK_VTOL_ARMOR_LOCATIONS,
} from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { DEFAULT_SUPPORT_ENGINE_TECH_RATING } from '@/utils/construction/vehicle/engine';
import { hasSixSideVehicleHull } from '@/utils/construction/vehicle/structure';

import type { IBlkExportResult } from './BlkExportServiceCore.types';

import {
  barArmorTypeCode,
  extractBlkIdentity,
  isClanChassisIdentity,
  validateBlkLine,
  validateSupportBarRating,
  validateSupportTechRating,
  writeBlkCommonHeader,
} from './BlkExportCommon';
import {
  formatArmorTechCode,
  formatArmorTypeCode,
  formatMotionType,
} from './BlkExportServiceCore.formatters';
import { tag } from './BlkExportServiceCore.writers';
import {
  formatVehicleEquipmentLine,
  getArmorMap,
  getPrimaryTurret,
  getSecondaryTurret,
  resolveVehicleBlkUnitType,
  resolveVehicleEquipmentBlock,
  resolveVehicleInternalType,
  SIX_SIDE_BLOCK_ORDER,
  SIX_SIDE_EXTRA_LOCATIONS,
  STANDARD_VEHICLE_BLOCK_ORDER,
  VTOL_BLOCK_ORDER,
  writeVehicleEngineTags,
  type ExportableVehicleUnit,
} from './BlkExportVehicleHelpers';
import { editorArmorTechLevel } from './editorArmorIdentity';

export type { ExportableVehicleUnit };

export function exportVehicleUnit(
  unit: ExportableVehicleUnit,
): IBlkExportResult {
  const errors: string[] = [];
  const lines: string[] = [];

  try {
    const identity = extractBlkIdentity(unit);
    const isClanChassis = isClanChassisIdentity(identity);
    const blkUnitType = resolveVehicleBlkUnitType(unit);
    const isSupport = unit.unitType === UnitType.SUPPORT_VEHICLE;
    const isVtolLayout =
      blkUnitType === 'VTOL' || blkUnitType === 'SupportVTOL';
    const isSixSide =
      !isVtolLayout &&
      hasSixSideVehicleHull({
        tonnage: unit.tonnage,
        motionType: unit.motionType,
        isSupportVehicle: isSupport,
      });

    const armorMap = getArmorMap(unit);
    const primaryTurret = getPrimaryTurret(unit);
    const secondaryTurret = getSecondaryTurret(unit);
    const hasTurret2Equipment = unit.equipment.some(
      (eq) => eq.location === VehicleLocation.TURRET_2,
    );
    const hasSecondTurret =
      secondaryTurret != null ||
      primaryTurret?.type === TurretType.DUAL ||
      (armorMap[VehicleLocation.TURRET_2] ?? 0) > 0 ||
      hasTurret2Equipment;

    if (isVtolLayout && hasSecondTurret) {
      errors.push(
        `${blkUnitType} does not support a second turret (Turret 2) in BLK format (BLKVTOLFile.java:127-133)`,
      );
    }

    if (
      isSixSide &&
      ((armorMap[VehicleLocation.LEFT] ?? 0) > 0 ||
        (armorMap[VehicleLocation.RIGHT] ?? 0) > 0)
    ) {
      errors.push(
        `${blkUnitType} uses a six-side armor layout and cannot export Left/Right armor values (BLKTankFile.java:187-193)`,
      );
    }

    if (
      !isSixSide &&
      SIX_SIDE_EXTRA_LOCATIONS.some((loc) => (armorMap[loc] ?? 0) > 0)
    ) {
      errors.push(
        `${blkUnitType} uses a four-side armor layout and cannot export six-side armor locations`,
      );
    }

    if (!isVtolLayout && (armorMap[VTOLLocation.ROTOR] ?? 0) > 0) {
      errors.push(
        `${blkUnitType} cannot export Rotor armor on a non-VTOL hull`,
      );
    }

    const hasTurret =
      hasSecondTurret ||
      primaryTurret != null ||
      (armorMap[VehicleLocation.TURRET] ?? 0) > 0 ||
      unit.equipment.some(
        (eq) =>
          eq.location === VehicleLocation.TURRET ||
          eq.isTurretMounted ||
          eq.isChinTurretMounted,
      );

    // Resolve and validate support BAR & tech ratings before emitting.
    let barRating: number | undefined;
    let armorTypeCode: number;
    if (isSupport) {
      const rawBar = 'barRating' in unit ? unit.barRating : undefined;
      const usesBarFlag =
        'usesBarArmor' in unit ? unit.usesBarArmor : undefined;
      const numericBarFromArmor =
        typeof unit.armorType === 'number'
          ? barRatingFromArmorCode(unit.armorType)
          : undefined;
      const hasBar =
        usesBarFlag === true ||
        numericBarFromArmor !== undefined ||
        (usesBarFlag === undefined &&
          rawBar !== null &&
          rawBar !== undefined &&
          rawBar > 0 &&
          unit.armorType === ArmorTypeEnum.STANDARD);

      if (hasBar) {
        // The installed material sets the mass, independently of protection.
        const material = numericBarFromArmor ?? resolveBarMaterialRating(unit);
        if (material === undefined) {
          errors.push(
            'Support vehicle BAR armor requires a valid barRating (2..10)',
          );
        }
        armorTypeCode = material === undefined ? 0 : barArmorTypeCode(material);
      } else {
        armorTypeCode =
          typeof unit.armorType === 'number'
            ? unit.armorType
            : Number(formatArmorTypeCode(unit.armorType));
      }
      // BLKFile.java:501-525. Native zero denotes an unstated rating.
      if (rawBar != null && rawBar !== 0) {
        validateSupportBarRating(rawBar, errors);
        barRating = rawBar;
      }
    } else {
      armorTypeCode =
        typeof unit.armorType === 'number'
          ? unit.armorType
          : Number(formatArmorTypeCode(unit.armorType));
    }

    let structuralTechRating: number | undefined;
    let engineTechRating: number | undefined;
    let armorTechRating: number | undefined;
    if (isSupport) {
      structuralTechRating =
        unit.structuralTechRating ?? DEFAULT_SUPPORT_ENGINE_TECH_RATING;
      engineTechRating = unit.engineTechRating ?? structuralTechRating;
      armorTechRating = unit.armorTechRating ?? structuralTechRating;
      validateSupportTechRating(
        structuralTechRating,
        'structural_tech_rating',
        errors,
      );
      validateSupportTechRating(engineTechRating, 'engine_tech_rating', errors);
      validateSupportTechRating(armorTechRating, 'armor_tech_rating', errors);
      if (
        'fuelTonnage' in unit &&
        unit.fuelTonnage !== undefined &&
        (!Number.isFinite(unit.fuelTonnage) || unit.fuelTonnage < 0)
      ) {
        errors.push(
          `Support vehicle fuelTonnage must be a finite non-negative number (got ${String(unit.fuelTonnage)})`,
        );
      }
      if (
        'baseChassisFireConWeight' in unit &&
        unit.baseChassisFireConWeight !== undefined &&
        (!Number.isFinite(unit.baseChassisFireConWeight) ||
          unit.baseChassisFireConWeight < 0)
      ) {
        errors.push(
          `Support vehicle baseChassisFireConWeight must be a finite non-negative number (got ${String(unit.baseChassisFireConWeight)})`,
        );
      }
    }

    const fuelType = 'fuelType' in unit ? unit.fuelType : undefined;
    if (fuelType !== undefined) {
      validateBlkLine(fuelType, `${blkUnitType} fuelType`, errors);
    }

    // Validate equipment blocks and lines before building output.
    const allowedBlocks: readonly string[] = isVtolLayout
      ? VTOL_BLOCK_ORDER
      : isSixSide
        ? SIX_SIDE_BLOCK_ORDER
        : STANDARD_VEHICLE_BLOCK_ORDER;
    const allowedSet = new Set<string>(allowedBlocks);
    const locationMap: Record<string, string[]> = {};
    for (const eq of unit.equipment) {
      const block = resolveVehicleEquipmentBlock(eq, hasSecondTurret);
      if (!allowedSet.has(block)) {
        errors.push(
          `Unsupported ${blkUnitType} equipment location "${block}" for "${eq.name}"`,
        );
        continue;
      }
      const line = formatVehicleEquipmentLine(eq);
      validateBlkLine(line, `${blkUnitType} equipment`, errors);
      if (!locationMap[block]) locationMap[block] = [];
      locationMap[block].push(line);
    }

    const transporters = unit.transporters ?? [];
    for (const entry of transporters) {
      validateBlkLine(entry, `${blkUnitType} transporter`, errors);
    }

    if (errors.length > 0) {
      return { success: false, errors };
    }

    // Header
    writeBlkCommonHeader(lines, blkUnitType, identity, { includeRole: true });

    // Movement
    const cruiseMP =
      'cruiseMP' in unit ? unit.cruiseMP : unit.movement.cruiseMP;
    const jumpMP =
      'movement' in unit ? unit.movement.jumpMP : (unit.jumpMP ?? 0);
    lines.push(tag('motion_type', formatMotionType(unit.motionType)));
    lines.push('');

    lines.push(tag('Tonnage', unit.tonnage.toString()));
    lines.push(tag('cruiseMP', cruiseMP.toString()));
    if (jumpMP > 0) {
      lines.push(tag('jumpingMP', jumpMP.toString()));
    }
    lines.push('');

    // Engine & fuel
    writeVehicleEngineTags(lines, unit, isClanChassis);
    if (isSupport && 'fuelTonnage' in unit && unit.fuelTonnage !== undefined) {
      lines.push(tag('fuel', unit.fuelTonnage.toString()));
    }
    // BLKFile.java:1293-1295: only a combustion engine states what it burns.
    if (fuelType !== undefined && unit.engineType === EngineType.ICE) {
      lines.push(tag('fuelType', fuelType));
    }
    lines.push('');

    // Internal structure
    const internalType = resolveVehicleInternalType(unit);
    if (internalType !== undefined && internalType !== 0) {
      lines.push(tag('internal_type', internalType.toString()));
    }

    // Armor type & tech
    lines.push(tag('armor_type', armorTypeCode.toString()));
    const armorTechLevel =
      'cruiseMP' in unit ? editorArmorTechLevel(unit) : unit.armorTechLevel;
    const armorTechValue =
      armorTechLevel !== undefined
        ? String(armorTechLevel)
        : formatArmorTechCode(
            isClanChassis ? TechBase.CLAN : TechBase.INNER_SPHERE,
          );
    lines.push(tag('armor_tech', armorTechValue));
    if (armorTechLevel !== undefined) {
      lines.push(tag('armor_tech_level', String(armorTechLevel)));
    }
    if (armorTechRating !== undefined) {
      lines.push(tag('armor_tech_rating', armorTechRating.toString()));
    }
    lines.push('');

    // Armor array (BLKTankFile.java:181-201, BLKVTOLFile.java:127-139).
    // MegaMek reads the <armor> length to decide whether a vehicle has a turret
    // (BLKTankFile.java:185, BLKVTOLFile.java:132), so a turretless vehicle
    // writes no Turret value.
    const armorLocations = isVtolLayout
      ? BLK_VTOL_ARMOR_LOCATIONS.filter(
          (loc) => hasTurret || loc !== VTOLLocation.TURRET,
        )
      : isSixSide
        ? BLK_SUPERHEAVY_ARMOR_LOCATIONS.filter(
            (loc) =>
              (hasTurret || loc !== SuperHeavyVehicleLocation.TURRET) &&
              (hasSecondTurret || loc !== SuperHeavyVehicleLocation.TURRET_2),
          )
        : BLK_DUAL_TURRET_ARMOR_LOCATIONS.filter(
            (loc) =>
              (hasTurret || loc !== VehicleLocation.TURRET) &&
              (hasSecondTurret || loc !== VehicleLocation.TURRET_2),
          );
    lines.push(
      tag('armor', armorLocations.map((loc) => armorMap[loc] ?? 0).join('\n')),
    );
    lines.push('');

    // Equipment blocks
    for (const block of allowedBlocks) {
      const items = locationMap[block];
      if (items && items.length > 0) {
        lines.push(tag(`${block} Equipment`, items.join('\n')));
        lines.push('');
      }
    }

    // Transporters (BLKFile.java:858-878)
    if (transporters.length > 0) {
      lines.push(tag('transporters', transporters.join('\n')));
      lines.push('');
    }

    // Support BAR and tech ratings (BLKFile.java:1060-1068)
    if (barRating !== undefined) {
      lines.push(tag('barrating', barRating.toString()));
    }
    if (structuralTechRating !== undefined) {
      lines.push(
        tag('structural_tech_rating', structuralTechRating.toString()),
      );
    }
    if (engineTechRating !== undefined) {
      lines.push(tag('engine_tech_rating', engineTechRating.toString()));
    }

    // Omni, allowances, and chassis flags (BLKFile.java:943-945,1272-1305)
    if ('isOmni' in unit && unit.isOmni) {
      lines.push(tag('omni', '1'));
    }
    if (
      'baseChassisTurretWeight' in unit &&
      unit.baseChassisTurretWeight !== undefined &&
      unit.baseChassisTurretWeight >= 0
    ) {
      lines.push(
        tag('baseChassisTurretWeight', unit.baseChassisTurretWeight.toString()),
      );
    }
    if (
      !isVtolLayout &&
      'baseChassisSecondaryTurretWeight' in unit &&
      unit.baseChassisSecondaryTurretWeight !== undefined &&
      unit.baseChassisSecondaryTurretWeight >= 0
    ) {
      lines.push(
        tag(
          'baseChassisTurret2Weight',
          unit.baseChassisSecondaryTurretWeight.toString(),
        ),
      );
    }
    if (
      'baseChassisSponsonPintleWeight' in unit &&
      unit.baseChassisSponsonPintleWeight !== undefined &&
      unit.baseChassisSponsonPintleWeight >= 0
    ) {
      lines.push(
        tag(
          'baseChassisSponsonPintleWeight',
          unit.baseChassisSponsonPintleWeight.toString(),
        ),
      );
    }
    // BLKFile.java:1285-1287 (MegaMek 48fcb2f64a1b): only Omni support vehicles
    // serialize baseChassisFireConWeight (ISupportVehicle lacks isOmni).
    if (
      isSupport &&
      (!('isOmni' in unit) || unit.isOmni) &&
      'baseChassisFireConWeight' in unit &&
      unit.baseChassisFireConWeight !== undefined &&
      unit.baseChassisFireConWeight >= 0
    ) {
      lines.push(
        tag(
          'baseChassisFireConWeight',
          unit.baseChassisFireConWeight.toString(),
        ),
      );
    }
    // BLKTankFile.java:268-270, BLKLargeSupportTankFile.java:188-190,
    // BLKSupportVTOLFile.java:189-191, BLKFile.java:1296-1298 (MegaMek 48fcb2f64a1b):
    // BLKVTOLFile and BLKSupportTankFile never read hasNoControlSystems.
    if (
      blkUnitType !== 'VTOL' &&
      blkUnitType !== 'SupportTank' &&
      'hasNoControlSystems' in unit &&
      unit.hasNoControlSystems === true
    ) {
      lines.push(tag('hasNoControlSystems', '1'));
    }
    if (!isSupport && 'isTrailer' in unit && unit.isTrailer) {
      lines.push(tag('trailer', '1'));
    }
    // BLKFile.java:1302-1304: written only when there are seats.
    if (!isSupport && 'extraCrewSeats' in unit && unit.extraCrewSeats) {
      lines.push(tag('extra_seats', unit.extraCrewSeats.toString()));
    }

    return {
      success: true,
      content: lines.join('\n'),
      errors,
    };
  } catch (e) {
    errors.push(`Vehicle export error: ${e}`);
    return { success: false, errors };
  }
}
