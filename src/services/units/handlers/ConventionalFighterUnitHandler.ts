/**
 * Conventional Fighter Unit Handler
 *
 * Handler for parsing, validating, and serializing conventional fighters.
 * Conventional fighters are atmospheric-only aircraft that cannot operate in space.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */

import {
  decodeBlkConventionalEngine,
  isClanBlkEngine,
  parseBlkEngineTag,
} from '@/services/conversion/blkEngineIdentity';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import {
  IConventionalFighter,
  ConventionalFighterEngineType,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';
import { IUnitParseResult } from '@/types/unit/UnitTypeHandler';
import { calculateAerospaceBVFromUnit } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  hasBombEquipment,
  parseAerospaceBasics,
  parseAerospaceEquipment,
  parseFighterCockpitType,
} from './aerospaceUnitHandlerShared';
import {
  UnitFieldParseMessages,
  UnitValidationMessages,
  combineCommonUnitFields,
  createParseMessages,
  createValidationMessages,
  pushSafeThrustAndStructureErrors,
  pushTonnageRangeErrors,
  serializeConfigurationWithRulesLevel,
} from './unitHandlerShared';

// ============================================================================
// Conventional Fighter Unit Handler
// ============================================================================

/**
 * Handler for conventional fighter units
 */
export class ConventionalFighterUnitHandler extends AbstractUnitTypeHandler<IConventionalFighter> {
  readonly unitType = UnitType.CONVENTIONAL_FIGHTER;
  readonly displayName: string = 'Conventional Fighter';

  /**
   * Get available locations for conventional fighters
   */
  getLocations(): readonly string[] {
    return Object.values(AerospaceLocation);
  }

  /**
   * Parse conventional fighter-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IConventionalFighter> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();

    const basics = parseAerospaceBasics(document, 0);

    if (basics.movement.safeThrust < 1) {
      errors.push('Conventional fighters must have at least 1 safe thrust');
    }

    if (basics.fuel < 40) {
      warnings.push('Very low fuel capacity');
    }

    // Serialized identity is independent of the conventional model enum.
    let engineTypeCode = document.engineType ?? 0;
    let conventionalEngineType: ConventionalFighterEngineType | undefined;
    try {
      engineTypeCode =
        parseBlkEngineTag('convfighter', document.rawTags?.engine_type) ??
        engineTypeCode;
      conventionalEngineType = decodeBlkConventionalEngine(engineTypeCode);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    const engineType = engineTypeCode;

    // Cockpit type
    const cockpitType = parseFighterCockpitType(document);

    // Equipment
    const equipment = parseAerospaceEquipment(document);

    // Bomb bay
    const hasBombBay = hasBombEquipment(document);
    const bombCapacity = hasBombBay ? Math.floor(document.tonnage * 0.1) : 0;

    // Tonnage limits for conventional fighters
    errors.push(...this.sourceSizeErrors(document.tonnage));

    return {
      unitType: UnitType.CONVENTIONAL_FIGHTER,
      motionType: AerospaceMotionType.AERODYNE,
      conventionalEngineType,
      // This family also carries FixedWingSupport, whose own loader applies.
      clanEngine: isClanBlkEngine(
        document.unitType.toLowerCase() === 'fixedwingsupport'
          ? 'FixedWingSupport'
          : 'ConvFighter',
        document.type,
        document.rawTags?.clan_engine,
      ),
      ...basics,
      engineType,
      cockpitType,
      equipment,
      hasBombBay,
      bombCapacity,
      errors,
      warnings,
    } satisfies Partial<IConventionalFighter> & UnitFieldParseMessages;
  }

  protected sourceSizeErrors(tonnage: number): string[] {
    return tonnage > 100
      ? ['Conventional fighters cannot exceed 100 tons']
      : [];
  }

  /**
   * Combine common and conventional fighter-specific fields
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<IConventionalFighter>,
  ): IConventionalFighter {
    const weightClass = getAerospaceWeightClass(commonFields.tonnage, {
      unitType: UnitType.CONVENTIONAL_FIGHTER,
      isFixedWingSupport: typeSpecificFields.isFixedWingSupport,
    });

    return combineCommonUnitFields<IConventionalFighter>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'conv-fighter',
      unitType: UnitType.CONVENTIONAL_FIGHTER,
      weightClass,
    });
  }

  /**
   * Serialize conventional fighter-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: IConventionalFighter,
  ): Partial<ISerializedUnit> {
    return serializeConfigurationWithRulesLevel(
      `Conventional Fighter (${unit.conventionalEngineType})`,
      unit.rulesLevel,
    );
  }

  /**
   * Deserialize from standard format
   */
  deserialize(
    _serialized: ISerializedUnit,
  ): IUnitParseResult<IConventionalFighter> {
    return createFailureResult([
      'Conventional Fighter deserialization not yet implemented',
    ]);
  }

  /**
   * Validate conventional fighter-specific rules
   */
  protected validateTypeSpecificRules(
    unit: IConventionalFighter,
  ): UnitValidationMessages {
    const { errors, warnings, infos } = createValidationMessages();

    pushTonnageRangeErrors(errors, unit.tonnage, {
      label: 'Conventional fighter',
      min: 5,
      max: 100,
    });

    pushSafeThrustAndStructureErrors(
      errors,
      unit,
      'Conventional fighters must have at least 1 safe thrust',
      'Conventional fighters must have at least 1 SI',
    );

    // Atmosphere-only warning
    infos.push('Conventional fighters cannot operate in space');

    return { errors, warnings, infos };
  }

  /**
   * Calculate conventional fighter weight
   */
  protected calculateTypeSpecificWeight(unit: IConventionalFighter): number {
    let weight = 0;

    // Engine weight (conventional uses ICE/turbine)
    const thrustRating = unit.movement.safeThrust * unit.tonnage;
    weight += thrustRating * 0.08; // Heavier than fusion

    // Structural weight
    weight += unit.tonnage * 0.1;

    // Armor weight
    weight += unit.totalArmorPoints / 16;

    // Fuel weight (conventional needs more fuel)
    weight += unit.fuel / 100; // Simplified

    // Cockpit
    weight += 2;

    return weight;
  }

  /**
   * Calculate BV through the aerospace BV calculator, the single owner of
   * the SI, armor and thrust rules.
   */
  protected calculateTypeSpecificBV(unit: IConventionalFighter): number {
    return calculateAerospaceBVFromUnit(unit).final;
  }

  /**
   * Calculate conventional fighter cost
   */
  protected calculateTypeSpecificCost(unit: IConventionalFighter): number {
    // Conventional fighters are cheaper than aerospace fighters
    let cost = 0;

    // Base structure cost
    cost += unit.tonnage * 20000;

    // Engine cost (cheaper than fusion)
    const thrustRating = unit.movement.safeThrust * unit.tonnage;
    cost += thrustRating * 3000;

    // Armor cost
    cost += unit.totalArmorPoints * 5000;

    // Avionics
    cost += 50000;

    return Math.round(cost);
  }
}

// ============================================================================
// Registration Helper
// ============================================================================

/**
 * Create Conventional Fighter handler instance
 */
export function createConventionalFighterHandler(): ConventionalFighterUnitHandler {
  return new ConventionalFighterUnitHandler();
}
