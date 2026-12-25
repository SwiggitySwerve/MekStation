/**
 * Calculation Service
 *
 * Computes derived values for mech builds.
 */

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { mapEngineType } from '@/services/units/unitLoaderService/componentMappers';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateJumpHeat } from '@/utils/construction/battleValueHeatTracking';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { logger } from '@/utils/logger';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import type { IEditableMech } from './editableMech.types';

import {
  calculateEditableComponentWeight,
  calculateTotalArmorPoints,
  calculateMaxArmorPoints,
  extractJumpMP,
} from './CalculationService.calculations';
import { isDoubleHeatSink } from './CalculationService.utils';
import {
  HEAT_SINK_CAPACITY_SINGLE,
  HEAT_SINK_CAPACITY_DOUBLE,
} from './constructionConstants';
import { buildEditableMechBVInput } from './editableMechProjection';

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
   * Weapon heat comes from the registry; before it is ready every lookup
   * misses and the total would be a silent 0. Start a load unless
   * one already failed (that waits for retry), then throw so callers show
   * "unavailable".
   */
  private requireReadyRegistry(operation: string) {
    const registry = getEquipmentRegistry();
    if (!registry.isReady()) {
      const loadError = registry.getError();
      if (!loadError) {
        registry.initialize().catch((error) => {
          logger.error('Failed to initialize equipment registry', error);
        });
      }
      throw new EquipmentRegistryNotReadyError(operation, loadError);
    }
    return registry;
  }

  /**
   * Calculate all totals for a mech
   */
  calculateTotals = (mech: IEditableMech): IMechTotals => {
    const rawTotalWeight = calculateEditableComponentWeight(mech);
    const weight = assessUnitWeight(rawTotalWeight, mech.tonnage, {
      unitType: UnitType.BATTLEMECH,
    });

    const armorPoints = calculateTotalArmorPoints(mech);
    const maxArmorPoints = calculateMaxArmorPoints(mech.tonnage);

    const usedSlots = mech.equipment.length;
    const totalSlots = 78;

    return {
      totalWeight: weight.allocated,
      remainingWeight: weight.remaining,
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

    const registry = this.requireReadyRegistry('calculateHeatProfile');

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
    const fitted = (id: string): boolean =>
      mech.equipment.some((eq) => eq.equipmentId.toLowerCase().includes(id));
    const hasPrototypeIJJ = fitted('prototype-improved-jump-jet');
    const jumpingHeat = calculateJumpHeat({
      jumpMP,
      engineType: mapEngineType(mech.engineType, mech.techBase),
      hasPrototypeIJJ,
      hasImprovedJJ: !hasPrototypeIJJ && fitted('improved-jump-jet'),
    });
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
    const runMP = calculateRunMP(walkMP, mech.armorType);
    const jumpMP = extractJumpMP(mech);

    return {
      walkMP,
      runMP,
      jumpMP,
    };
  };
}

// Singleton instance with lazy initialization
const calculationServiceFactory: SingletonFactory<CalculationService> =
  createSingleton((): CalculationService => new CalculationService());

export function getCalculationService(): CalculationService {
  return calculationServiceFactory.get();
}

/** @internal Legacy alias */
export function _resetCalculationService(): void {
  calculationServiceFactory.reset();
}
