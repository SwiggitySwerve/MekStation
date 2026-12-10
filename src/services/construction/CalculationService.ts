/**
 * Calculation Service
 *
 * Computes derived values for mech builds.
 *
 * @spec openspec/specs/construction-services/spec.md
 */

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EngineType } from '@/types/construction/EngineType';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { logger } from '@/utils/logger';

import {
  calculateTotalArmorPoints,
  calculateArmorWeight,
  calculateMaxArmorPoints,
  extractJumpMP,
} from './CalculationService.calculations';
import { isDoubleHeatSink } from './CalculationService.utils';
import {
  HEAT_SINK_CAPACITY_SINGLE,
  HEAT_SINK_CAPACITY_DOUBLE,
} from './constructionConstants';
import { buildEditableMechBVInput } from './editableMechProjection';
import { IEditableMech } from './MechBuilderService';

/**
 * Thrown when a heat read runs before the equipment registry hydrates.
 * Weapon heat comes from the registry, so an answer then would be a
 * silent 0; callers gate on readiness and show "unavailable" instead.
 */
export class EquipmentRegistryNotReadyError extends Error {
  constructor(operation: string) {
    super(`Equipment registry is not ready: ${operation} needs weapon data`);
    this.name = 'EquipmentRegistryNotReadyError';
  }
}

/**
 * Mech totals summary
 */
export interface IMechTotals {
  readonly totalWeight: number;
  readonly remainingWeight: number;
  readonly maxWeight: number;
  readonly totalArmorPoints: number;
  readonly maxArmorPoints: number;
  readonly usedCriticalSlots: number;
  readonly totalCriticalSlots: number;
}

/**
 * Heat profile analysis
 */
export interface IHeatGeneration {
  readonly alphaStrikeHeat: number;
  readonly movementHeat: number;
  readonly movementMode: 'running' | 'jumping';
}

export interface IHeatProfile extends IHeatGeneration {
  readonly heatGenerated: number;
  readonly heatDissipated: number;
  readonly netHeat: number;
}

/**
 * Movement profile
 */
export interface IMovementProfile {
  readonly walkMP: number;
  readonly runMP: number;
  readonly jumpMP: number;
  readonly sprintMP?: number;
}

/**
 * Calculation service interface
 */
export interface ICalculationService {
  calculateTotals(mech: IEditableMech): IMechTotals;
  calculateBattleValue(mech: IEditableMech): number;
  calculateHeatProfile(mech: IEditableMech): IHeatProfile;
  calculateMovement(mech: IEditableMech): IMovementProfile;
}

/**
 * Calculation Service implementation
 */
export class CalculationService implements ICalculationService {
  /**
   * Calculate all totals for a mech
   */
  calculateTotals = (mech: IEditableMech): IMechTotals => {
    const weights = this.calculateComponentWeights(mech);
    const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);

    const armorPoints = calculateTotalArmorPoints(mech);
    const maxArmorPoints = calculateMaxArmorPoints(mech.tonnage);

    const usedSlots = mech.equipment.length;
    const totalSlots = 78;

    return {
      totalWeight,
      remainingWeight: mech.tonnage - totalWeight,
      maxWeight: mech.tonnage,
      totalArmorPoints: armorPoints,
      maxArmorPoints,
      usedCriticalSlots: usedSlots,
      totalCriticalSlots: totalSlots,
    };
  };

  /**
   * Calculate Battle Value using the validated BV 2.0 engine.
   *
   * Uses the same source-input owner as validate:bv, with live editor changes.
   *
   * @spec openspec/specs/battle-value-system/spec.md
   */
  calculateBattleValue = (mech: IEditableMech): number => {
    const input = buildEditableMechBVInput(mech);
    return calculateUnitBV(input, input.id).bv;
  };

  calculateHeatProfile = (mech: IEditableMech): IHeatProfile => {
    const heatSinkCapacity = isDoubleHeatSink(mech.heatSinkType)
      ? HEAT_SINK_CAPACITY_DOUBLE
      : HEAT_SINK_CAPACITY_SINGLE;
    const heatDissipated = mech.heatSinkCount * heatSinkCapacity;

    const registry = getEquipmentRegistry();

    if (!registry.isReady()) {
      registry.initialize().catch((error) => {
        logger.error('Failed to initialize equipment registry', error);
      });
      throw new EquipmentRegistryNotReadyError('calculateHeatProfile');
    }

    let weaponHeat = 0;

    for (const slot of mech.equipment) {
      const result = registry.lookup(slot.equipmentId);
      if (result.found && result.equipment && 'heat' in result.equipment) {
        const heat = (result.equipment as { heat: number }).heat;
        weaponHeat += heat;
      }
    }

    const jumpMP = extractJumpMP(mech);

    const runningHeat = 2;
    const jumpingHeat = jumpMP;
    const movementHeat = Math.max(runningHeat, jumpingHeat);

    const alphaStrikeHeat = weaponHeat;
    const heatGenerated = weaponHeat + movementHeat;

    return {
      heatGenerated,
      heatDissipated,
      netHeat: heatGenerated - heatDissipated,
      alphaStrikeHeat,
      movementHeat,
      movementMode: jumpingHeat > runningHeat ? 'jumping' : 'running',
    };
  };

  /**
   * Calculate movement profile including jump MP from jump jets
   */
  calculateMovement = (mech: IEditableMech): IMovementProfile => {
    const walkMP = mech.walkMP;
    const runMP = calculateRunMP(walkMP);
    const jumpMP = extractJumpMP(mech);

    return {
      walkMP,
      runMP,
      jumpMP,
    };
  };

  // ============================================================================
  // HELPER METHODS
  // ============================================================================

  private calculateComponentWeights(
    mech: IEditableMech,
  ): Record<string, number> {
    return {
      structure: mech.tonnage * 0.1,
      engine: this.getEngineWeight(mech.engineRating, mech.engineType),
      gyro: Math.ceil(mech.engineRating / 100),
      cockpit: 3,
      armor: calculateArmorWeight(mech),
      heatSinks: Math.max(0, mech.heatSinkCount - 10),
    };
  }

  /**
   * Map engine type string to EngineType enum
   */
  private mapEngineType(type: string): EngineType {
    const typeUpper = type.toUpperCase();
    if (typeUpper.includes('XL') && typeUpper.includes('CLAN')) {
      return EngineType.XL_CLAN;
    }
    if (typeUpper.includes('XL')) {
      return EngineType.XL_IS;
    }
    if (typeUpper.includes('LIGHT')) {
      return EngineType.LIGHT;
    }
    if (typeUpper.includes('XXL')) {
      return EngineType.XXL;
    }
    if (typeUpper.includes('COMPACT')) {
      return EngineType.COMPACT;
    }
    if (typeUpper.includes('ICE') || typeUpper.includes('COMBUSTION')) {
      return EngineType.ICE;
    }
    if (typeUpper.includes('FUEL')) {
      return EngineType.FUEL_CELL;
    }
    if (typeUpper.includes('FISSION')) {
      return EngineType.FISSION;
    }
    return EngineType.STANDARD;
  }

  /**
   * Calculate engine weight using proper TechManual formula
   */
  private getEngineWeight(rating: number, type: string): number {
    const engineType = this.mapEngineType(type);
    return calculateEngineWeight(rating, engineType);
  }
}

// Singleton instance with lazy initialization
const calculationServiceFactory: SingletonFactory<CalculationService> =
  createSingleton((): CalculationService => new CalculationService());

export function getCalculationService(): CalculationService {
  return calculationServiceFactory.get();
}

export function resetCalculationService(): void {
  calculationServiceFactory.reset();
}

/** @internal Legacy alias */
export function _resetCalculationService(): void {
  calculationServiceFactory.reset();
}
