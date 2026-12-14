/**
 * Small Craft Unit Handler
 *
 * Handler for parsing, validating, and serializing small craft.
 * Small craft are spacecraft between aerospace fighters and DropShips (100-200 tons).
 * Includes shuttles, assault boats, and armed cutters.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */

import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
import {
  parseNativeSmallCraftArmorWeight,
  validateSmallCraftArmorTonnage,
} from '@/services/conversion/smallCraftArmorWeight';
import { SmallCraftLocation } from '@/types/construction/UnitLocation';
import armorOrder from '@/types/formats/blk-aerospace-armor.json';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import {
  AerospaceArc,
  AerospaceSubType,
  ISmallCraft,
  ISmallCraftMountedEquipment,
} from '@/types/unit/AerospaceInterfaces';
import {
  AerospaceMotionType,
  IAerospaceMovement,
} from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';
import { IUnitParseResult } from '@/types/unit/UnitTypeHandler';
import { normalizeArcLocation } from '@/utils/construction/aerospace/aerospaceBVArcs';
import { calculateAerospaceBVFromUnit } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { isRearMountedAerospaceEquipment } from '@/utils/construction/aerospace/aerospaceMountFlags';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { validateSmallCraftSourceLimits } from '@/utils/construction/aerospace/validationRules';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  UnitFieldParseMessages,
  UnitValidationMessages,
  combineCommonUnitFields,
  createParseMessages,
  createValidationMessages,
  pushSourceLoadNumberErrors,
  withConstructionDiagnostics,
  serializeConfigurationWithRulesLevel,
} from './unitHandlerShared';

const SMALL_CRAFT_REAR_PREFIX = /^\(r\)\s+/i;

type SmallCraftParsedEquipment = ISmallCraftMountedEquipment & {
  readonly isRearMounted?: boolean;
};

// ============================================================================
// Constants
// ============================================================================

/**
 * Map location strings to SmallCraftLocation enum
 */
const LOCATION_MAP: Record<string, SmallCraftLocation> = {
  nose: SmallCraftLocation.NOSE,
  'nose equipment': SmallCraftLocation.NOSE,
  'left side': SmallCraftLocation.LEFT_SIDE,
  'left side equipment': SmallCraftLocation.LEFT_SIDE,
  'right side': SmallCraftLocation.RIGHT_SIDE,
  'right side equipment': SmallCraftLocation.RIGHT_SIDE,
  aft: SmallCraftLocation.AFT,
  'aft equipment': SmallCraftLocation.AFT,
  hull: SmallCraftLocation.HULL,
  'hull equipment': SmallCraftLocation.HULL,
};

// ============================================================================
// Small Craft Unit Handler
// ============================================================================

/**
 * Handler for small craft units
 */
export class SmallCraftUnitHandler extends AbstractUnitTypeHandler<ISmallCraft> {
  readonly unitType = UnitType.SMALL_CRAFT;
  readonly displayName = 'Small Craft';

  /**
   * Get available locations for small craft
   */
  getLocations(): readonly string[] {
    return Object.values(SmallCraftLocation);
  }

  /**
   * Parse small craft-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<ISmallCraft> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();
    pushSourceLoadNumberErrors(errors, document, 'safeThrust');
    if (errors.length > 0) return { errors, warnings };

    // Motion type (aerodyne or spheroid)
    const motionTypeStr = document.motionType?.toLowerCase() || 'aerodyne';
    const motionType =
      motionTypeStr === 'spheroid'
        ? AerospaceMotionType.SPHEROID
        : AerospaceMotionType.AERODYNE;

    // Movement - thrust values
    const safeThrust = document.safeThrust || 0;
    const maxThrust = calculateMaxThrust(safeThrust);
    const movement: IAerospaceMovement = { safeThrust, maxThrust };

    // Fuel
    const fuel = document.fuel || 0;

    // Structural integrity
    const structuralIntegrity = document.structuralIntegrity || 0;

    // Heat sinks
    const heatSinks = document.heatsinks || 0;
    const heatSinkType = document.sinkType || 0;

    // Engine and armor types
    // SmallCraft.java:129-130 uses an ICE runtime placeholder, not construction.
    const engineType = blkEngineCode('ICE');
    warnings.push(
      `SmallCraft ICE runtime placeholder; ignored engine_type ${JSON.stringify(document.rawTags?.engine_type ?? document.engineType)}`,
    );
    const armorType = document.armorType || 0;

    // Parse armor by arc
    const armor = document.armor || [];
    const armorByArc = this.parseArmorByArc(armor);
    const totalArmorPoints = armor.reduce((sum, val) => sum + val, 0);

    // Optional explicit paid armor mass (<armorWeight>, BLKSmallCraftFile.java:200-204)
    const parsedArmorWeight = parseNativeSmallCraftArmorWeight(
      document.rawTags,
    );
    if (!parsedArmorWeight.ok) {
      errors.push(parsedArmorWeight.error);
    }

    // Equipment
    const equipment = this.parseEquipment(document, errors);

    // Crew and passengers
    const crew = document.crew || 2;
    const passengers = document.passengers || 0;

    // Cargo capacity
    const cargoCapacity = this.parseCargoCapacity(document);

    // Escape pods and life boats
    const escapePods = document.escapePod || 0;
    const lifeBoats = document.lifeBoat || 0;

    return {
      unitType: UnitType.SMALL_CRAFT,
      motionType,
      movement,
      fuel,
      structuralIntegrity,
      heatSinks,
      heatSinkType,
      engineType,
      armorType,
      armor,
      armorByArc,
      totalArmorPoints,
      equipment,
      crew,
      passengers,
      cargoCapacity,
      escapePods,
      lifeBoats,
      ...(parsedArmorWeight.present && parsedArmorWeight.ok
        ? { armorTonnage: parsedArmorWeight.value }
        : {}),
      errors,
      warnings,
    } satisfies Partial<ISmallCraft> & UnitFieldParseMessages;
  }

  /**
   * Parse armor values into arc-keyed object
   */
  private parseArmorByArc(armor: readonly number[]): {
    nose: number;
    leftSide: number;
    rightSide: number;
    aft: number;
  } {
    return {
      nose: armor[armorOrder.largeCraft.indexOf('NOSE')] || 0,
      leftSide: armor[armorOrder.largeCraft.indexOf('LEFT_SIDE')] || 0,
      rightSide: armor[armorOrder.largeCraft.indexOf('RIGHT_SIDE')] || 0,
      aft: armor[armorOrder.largeCraft.indexOf('AFT')] || 0,
    };
  }

  /**
   * Parse cargo capacity from document
   */
  private parseCargoCapacity(document: IBlkDocument): number {
    const rawTags = document.rawTags || {};
    const cargoStr = rawTags['cargo'] || rawTags['cargocapacity'];
    if (Array.isArray(cargoStr)) {
      return parseFloat(cargoStr[0]) || 0;
    }
    return parseFloat(String(cargoStr)) || 0;
  }

  /**
   * Parse equipment from BLK document.
   * Pinned MegaMek 48fcb2f64:
   * - BLKSmallCraftFile.java:191-193 (Nose, Left Side, Right Side, Aft, Hull)
   * - BLKSmallCraftFile.java:237-240 ((R) rear-mount prefix)
   * - BLKSmallCraftFile.java:273-281 (rear hull is invalid and corrected to non-rear)
   */
  private parseEquipment(
    document: IBlkDocument,
    errors: string[],
  ): readonly SmallCraftParsedEquipment[] {
    const equipment: SmallCraftParsedEquipment[] = [];
    let mountId = 0;

    for (const [locationKey, items] of Object.entries(
      document.equipmentByLocation,
    )) {
      const location = this.normalizeLocation(locationKey);
      if (location === undefined) {
        errors.push(`Unrecognized equipment location "${locationKey}"`);
        continue;
      }

      for (const rawItem of items) {
        const trimmed = rawItem.trim();
        if (!trimmed) continue;
        const hasRearPrefix = SMALL_CRAFT_REAR_PREFIX.test(trimmed);
        const token = hasRearPrefix
          ? trimmed.replace(SMALL_CRAFT_REAR_PREFIX, '').trim()
          : trimmed;
        const isRearMounted =
          hasRearPrefix && location !== SmallCraftLocation.HULL;
        equipment.push({
          id: `mount-${mountId++}`,
          equipmentId: token,
          name: token,
          location,
          ...(isRearMounted ? { isRearMounted: true } : {}),
        });
      }
    }

    return equipment;
  }

  /**
   * Normalize location string to SmallCraftLocation enum
   */
  private normalizeLocation(
    locationKey: string,
  ): SmallCraftLocation | undefined {
    const normalized = locationKey.toLowerCase();
    return Object.hasOwn(LOCATION_MAP, normalized)
      ? LOCATION_MAP[normalized]
      : undefined;
  }

  /**
   * Combine common and small craft-specific fields
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<ISmallCraft>,
  ): ISmallCraft {
    const unit = combineCommonUnitFields<ISmallCraft>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'small-craft',
      unitType: UnitType.SMALL_CRAFT,
      weightClass: getAerospaceWeightClass(commonFields.tonnage, {
        unitType: UnitType.SMALL_CRAFT,
      }),
    });
    return withConstructionDiagnostics(unit, this.validate(unit));
  }

  /**
   * Serialize small craft-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: ISmallCraft,
  ): Partial<ISerializedUnit> {
    return serializeConfigurationWithRulesLevel(
      String(unit.motionType),
      unit.rulesLevel,
    );
  }

  /**
   * Deserialize from standard format
   */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<ISmallCraft> {
    return createFailureResult([
      'Small Craft deserialization not yet implemented',
    ]);
  }

  /**
   * Validate small craft-specific rules
   */
  protected validateTypeSpecificRules(
    unit: ISmallCraft,
  ): UnitValidationMessages {
    const { errors, warnings, infos } = createValidationMessages();

    errors.push(...validateSmallCraftSourceLimits(unit));

    if (unit.armorTonnage !== undefined) {
      const paidValidation = validateSmallCraftArmorTonnage(unit.armorTonnage);
      if (!paidValidation.ok) {
        errors.push(paidValidation.error);
      }
    }

    // Crew validation
    if (unit.crew < 1) {
      warnings.push('Small craft has no crew assigned');
    }

    // Escape capacity check
    const totalPersonnel = unit.crew + unit.passengers;
    const escapeCapacity = unit.escapePods * 7 + unit.lifeBoats * 6;
    if (escapeCapacity < totalPersonnel && totalPersonnel > 0) {
      warnings.push(
        `Insufficient escape capacity (${escapeCapacity}) for personnel (${totalPersonnel})`,
      );
    }

    return { errors, warnings, infos };
  }

  /**
   * Calculate small craft weight
   */
  protected calculateTypeSpecificWeight(unit: ISmallCraft): number {
    // Small craft weight calculation is complex
    return unit.tonnage;
  }

  /**
   * Calculate BV through the aerospace BV calculator, the single owner of
   * the SI, armor and thrust rules. Resolves raw/explicit rear mounting while
   * preserving physical arc context and rejects incomplete/invalid inputs.
   */
  protected calculateTypeSpecificBV(unit: ISmallCraft): number {
    if (
      !Number.isFinite(unit.structuralIntegrity) ||
      unit.structuralIntegrity < 0 ||
      !Number.isFinite(unit.totalArmorPoints) ||
      unit.totalArmorPoints < 0
    ) {
      throw new Error(
        'Small Craft BV is incomplete: Missing or invalid structural integrity or total armor',
      );
    }
    if (
      !unit.movement ||
      !Number.isFinite(unit.movement.safeThrust) ||
      unit.movement.safeThrust < 0 ||
      !Number.isFinite(unit.movement.maxThrust) ||
      unit.movement.maxThrust < 0
    ) {
      throw new Error(
        'Small Craft BV is incomplete: Missing or invalid thrust',
      );
    }
    if (!Number.isSafeInteger(unit.heatSinks) || unit.heatSinks < 0) {
      throw new Error(
        'Small Craft BV is incomplete: Missing or invalid heat sink count',
      );
    }
    if (unit.heatSinkType !== 0 && unit.heatSinkType !== 1) {
      throw new Error(
        `Small Craft BV is incomplete: Unsupported heat sink type (${String(unit.heatSinkType)})`,
      );
    }

    const equipment: SmallCraftParsedEquipment[] = unit.equipment.map(
      (rawMount, index) => {
        const mount = rawMount as SmallCraftParsedEquipment;
        const arc = normalizeArcLocation(
          mount.location,
          AerospaceSubType.SMALL_CRAFT,
        );
        if (arc === null) {
          throw new Error(
            `Small Craft BV is incomplete: Unsupported firing arc "${mount.location}" on mount ${index} (${mount.equipmentId})`,
          );
        }
        const trimmed = mount.equipmentId.trim();
        const hasRawRearPrefix = SMALL_CRAFT_REAR_PREFIX.test(trimmed);
        const token = hasRawRearPrefix
          ? trimmed.replace(SMALL_CRAFT_REAR_PREFIX, '').trim()
          : trimmed;
        const rearFlag =
          mount.isRearMounted ??
          (hasRawRearPrefix || isRearMountedAerospaceEquipment(token));
        // BLKSmallCraftFile.java:273-281: rear hull is invalid and corrected to non-rear.
        const isRearMounted = arc !== AerospaceArc.FUSELAGE && rearFlag;
        return {
          ...mount,
          equipmentId: token,
          isRearMounted,
        };
      },
    );

    const breakdown = calculateAerospaceBVFromUnit({
      ...unit,
      equipment,
    });
    if (!Number.isFinite(breakdown.final)) {
      throw new Error(
        'Small Craft BV is incomplete: Non-finite aerospace BV result',
      );
    }
    return breakdown.final;
  }
}

// ============================================================================
// Registration Helper
// ============================================================================

/**
 * Create Small Craft handler instance
 */
export function createSmallCraftHandler(): SmallCraftUnitHandler {
  return new SmallCraftUnitHandler();
}
