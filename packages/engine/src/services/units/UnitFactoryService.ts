/**
 * Unit Factory Service
 *
 * Converts ISerializedUnit to runtime IBattleMech objects.
 * Handles equipment resolution, validation, and derived value calculation.
 *
 * @module services/units/UnitFactoryService
 */

import { validatePaidArmorOverAllocation } from '@/services/construction/paidArmorOverAllocation';
import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { getTotalAllocatedArmor } from '@/types/construction/ArmorAllocation';
import {
  IBattleMech,
  IUnitMetadata,
  IEngineConfiguration,
  IGyroConfiguration,
  IStructureConfiguration,
  IHeatSinkConfiguration,
  IMovementConfiguration,
  UnitType,
} from '@/types/unit/BattleMechInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';
import { validateEngineRating } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { getHeatSinkSummary } from '@/utils/construction/heatSinkCalculations';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import {
  parseTechBase,
  parseRulesLevel,
  parseEra,
  parseMechConfiguration,
  getWeightClass,
} from './EnumParserRegistry';
import {
  buildEquipmentList,
  buildCriticalSlots,
} from './UnitFactoryService.builders';
import { computeSerializedUnitBV } from './UnitFactoryService.bv';
import {
  buildStructurePoints,
  buildArmorAllocation,
  calculateTotalArmor,
  calculateTotalWeight,
} from './UnitFactoryService.calculations';
import {
  mapArmorAllocation,
  mapArmorType,
  mapCockpitType,
  mapEngineType,
  mapGyroType,
  mapHeatSinkType,
  mapStructureType,
  resolveDefinitionComponentTechBase,
} from './unitLoaderService/componentMappers';

/**
 * Factory result
 */
export interface IUnitFactoryResult {
  readonly success: boolean;
  readonly unit: IBattleMech | null;
  readonly errors: string[];
  readonly warnings: string[];
}

export class UnitFactoryService {
  constructor() {}

  createFromSerialized(data: ISerializedUnit): IUnitFactoryResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      const techBase = parseTechBase(data.techBase);
      const rulesLevel = parseRulesLevel(data.rulesLevel);
      const era = parseEra(data.era);
      const configuration = parseMechConfiguration(data.configuration);
      const weightClass = getWeightClass(data.tonnage);

      const extendedData = data as ISerializedUnit & {
        source?: string;
        role?: string;
        mulId?: number;
      };

      const metadata: IUnitMetadata = {
        chassis: data.chassis,
        model: data.model,
        variant: data.variant,
        source: extendedData.source,
        era,
        year: data.year,
        rulesLevel,
        role: extendedData.role,
        manufacturer: data.fluff?.manufacturer,
        primaryFactory: data.fluff?.primaryFactory,
      };

      const engineType = mapEngineType(data.engine.type, techBase);
      const gyroType = mapGyroType(data.gyro.type);
      const heatSinkType = mapHeatSinkType(data.heatSinks.type);
      const armorType = mapArmorType(data.armor.type, techBase);
      const cockpitType = mapCockpitType(data.cockpit);
      const heatSinkSummary = getHeatSinkSummary(
        data.heatSinks.count,
        heatSinkType,
        data.engine.rating,
        engineType,
      );

      const engine: IEngineConfiguration = {
        type: engineType,
        rating: data.engine.rating,
        integralHeatSinks: heatSinkSummary.integrated,
      };

      const gyro: IGyroConfiguration = {
        type: gyroType,
        weight: validateEngineRating(data.engine.rating).isValid
          ? calculateGyroWeight(data.engine.rating, gyroType)
          : Number.NaN,
      };

      const structurePoints = buildStructurePoints(data.tonnage);
      const structure: IStructureConfiguration = {
        type: mapStructureType(data.structure.type, techBase),
        points: structurePoints,
      };

      const heatSinks: IHeatSinkConfiguration = {
        type: heatSinkType,
        total: data.heatSinks.count,
        integrated: heatSinkSummary.integrated,
        external: heatSinkSummary.external,
      };

      const movement: IMovementConfiguration = {
        walkMP: data.movement.walk,
        runMP: calculateRunMP(data.movement.walk, data.armor.type),
        jumpMP: data.movement.jump,
        jumpJetType: data.movement.jumpJetType,
        hasMASC: data.movement.enhancements?.includes('MASC') || false,
        hasSupercharger:
          data.movement.enhancements?.includes('Supercharger') || false,
        hasTSM: data.movement.enhancements?.includes('TSM') || false,
      };

      const armorAllocation = buildArmorAllocation(data.armor.allocation);
      const totalArmorPoints = calculateTotalArmor(armorAllocation);

      const equipment = buildEquipmentList(data.equipment);

      const criticalSlots = buildCriticalSlots(data.criticalSlots);

      const rawTotalWeight = calculateTotalWeight(
        data,
        engine,
        gyro,
        heatSinks,
        armorType,
      );
      const weight = assessUnitWeight(rawTotalWeight, data.tonnage, {
        unitType: UnitType.BATTLEMECH,
      });
      const totalWeight = weight.allocated;
      const remainingTonnage = weight.remaining;

      if (data.armor.paidTonnage !== undefined) {
        const armorTechBase =
          resolveDefinitionComponentTechBase(data, 'armor') ?? techBase;
        const activeArmorPoints = getTotalAllocatedArmor(
          mapArmorAllocation(data.armor.allocation),
          configuration,
        );
        for (const issue of validatePaidArmorOverAllocation({
          tonnage: data.tonnage,
          configuration,
          frankenStructure: data.structure,
          totalArmorPoints: activeArmorPoints,
          armorType: data.armor.type,
          techBase: armorTechBase,
          sourceArmor: data.armor,
        })) {
          errors.push(issue.message);
        }
      }

      // IBattleMech extends IValuedComponent (readonly battleValue: number);
      // compute via the verified BV owner and fail closed to NaN (never 0) on
      // incomplete/unresolvable data so isValuedComponent stays false.
      const battleValue = computeSerializedUnitBV(
        data,
        engine,
        gyro,
        heatSinks,
        armorType,
      );
      if (!Number.isFinite(battleValue)) {
        warnings.push(
          'Battle Value unavailable: incomplete or invalid unit data',
        );
      }

      // Build the mech
      const mech: IBattleMech = {
        id: data.id,
        name: `${data.chassis} ${data.model}`,
        techBase,
        rulesLevel,
        introductionYear: data.year,
        era,
        unitType: UnitType.BATTLEMECH,
        configuration,
        tonnage: data.tonnage,
        weightClass,
        metadata,
        engine,
        gyro,
        cockpitType,
        structure,
        armorType,
        armorAllocation,
        totalArmorPoints,
        heatSinks,
        movement,
        equipment,
        criticalSlots,
        quirks: data.quirks,
        totalWeight,
        remainingTonnage,
        isValid: errors.length === 0 && !weight.overweight,
        validationErrors: errors,
        cost: 0, // Would need full cost calculation
        battleValue,
      };

      return {
        success: true,
        unit: mech,
        errors,
        warnings,
      };
    } catch (e) {
      errors.push(`Factory error: ${e}`);
      return {
        success: false,
        unit: null,
        errors,
        warnings,
      };
    }
  }
}

const unitFactoryServiceFactory: SingletonFactory<UnitFactoryService> =
  createSingleton((): UnitFactoryService => new UnitFactoryService());

/**
 * Convenience function to get the factory instance
 */
export function getUnitFactory(): UnitFactoryService {
  return unitFactoryServiceFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetUnitFactory(): void {
  unitFactoryServiceFactory.reset();
}
