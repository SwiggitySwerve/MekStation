/**
 * Vehicle Power Amplifier Calculations
 *
 * ICE and fuel-cell combat vehicles require power amplifiers for qualifying
 * energy weapons. Fusion and fission engines are exempt. Vehicle flamers and
 * Clan chemical lasers do not contribute amplifier weight.
 *
 * Rules (TechManual):
 * - Weight = ceil(totalEnergyWeaponWeight × 0.10 / 0.5) × 0.5
 */

import type { IEquipmentItem } from '@/types/equipment';

import {
  EngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { formatTonnage, toTonnageHundredths } from '@/utils/physical/tonnage';
import { ceilComponentTons, isValidWeight } from '@/utils/physical/weightUtils';

import { NON_FUSION_ENGINE_TYPES } from './engine';

// TestTank.java:748-749 at 48fcb2f6 excludes the VehicleFlamerWeapon class.
// ISVehicleFlamer.java:52, ISHeavyFlamer.java:54, CLHeavyFlamer.java:54.
const VEHICLE_FLAMER_IDS = new Set([
  'vehicle-flamer',
  'heavy-flamer',
  'clheavyflamer-registry',
]);

// =============================================================================
// Power Amplifier Weight
// =============================================================================

/**
 * Compute power amplifier weight required for a given total energy-weapon weight.
 *
 * MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `Entity.java:16145-16182` (`getPowerAmplifierWeight`: `RoundWeight.nextHalfTon(total / 10.0)`)
 * - `RoundWeight.java:56,119-121,164-166` (gram truncation before half-ton ceiling)
 * - `TestTank.java:739-765`; `TestSupportVehicle.java:871-903`
 *
 * @param totalEnergyWeaponWeight - Sum of weights of all energy weapons on the vehicle (tons)
 * @returns Power amplifier weight in tons, or NaN when input weight is invalid
 */
export function computePowerAmplifierWeight(
  totalEnergyWeaponWeight: number,
): number {
  if (!isValidWeight(totalEnergyWeaponWeight)) return Number.NaN;
  if (totalEnergyWeaponWeight === 0) return 0;
  return ceilComponentTons(totalEnergyWeaponWeight / 10, 'half-ton');
}

/**
 * Check whether power amplifiers are required for this engine/vehicle combination.
 *
 * Fission engines are exempt (MegaMek TestTank.getWeightPowerAmp).
 *
 * @param engineType - The vehicle's engine type
 * @returns true if power amps are needed for any energy weapons
 */
export function requiresPowerAmplifiers(
  engineType: VehicleEngineType,
): boolean {
  return (
    NON_FUSION_ENGINE_TYPES.has(engineType) && engineType !== EngineType.FISSION
  );
}

/**
 * Whether a piece of equipment counts towards the power amplifier weight:
 * an energy weapon that is not ammunition-fed. Clan chemical lasers and
 * vehicle flamers burn ammunition, so they need no amplifier
 * (MegaMek TestTank.getWeightPowerAmp).
 */
export function isPowerAmplifierEnergyWeapon(
  item: Pick<IEquipmentItem, 'category' | 'special'> &
    Partial<Pick<IEquipmentItem, 'id' | 'name'>>,
): boolean {
  // Heat-only consumers may have a native name without an equipment id.
  const vehicleFlamer =
    item.id !== undefined
      ? VEHICLE_FLAMER_IDS.has(item.id)
      : /^(?:vehicleflamer|flamervehicle|heavyflamer)$/.test(
          item.name?.toLowerCase().replace(/[^a-z0-9]/g, '') ?? '',
        );
  return (
    item.category === EquipmentCategory.ENERGY_WEAPON &&
    !item.special?.includes('Requires ammo') &&
    !vehicleFlamer
  );
}

// =============================================================================
// Validation
// =============================================================================

export interface PowerAmpValidationResult {
  isValid: boolean;
  required: boolean;
  computedWeight: number;
  errors: Array<{ ruleId: string; message: string }>;
}

/**
 * Validate power amplifier configuration.
 *
 * Emits VAL-VEHICLE-POWER-AMP when:
 * - Non-fusion engine has energy weapons but power amps are missing/underweight
 *
 * @param engineType - The vehicle's engine type
 * @param totalEnergyWeaponWeight - Total tons of energy weapons mounted
 * @param declaredPowerAmpWeight - The power amp weight declared in the build (0 if absent)
 */
export function validatePowerAmplifiers(
  engineType: VehicleEngineType,
  totalEnergyWeaponWeight: number,
  declaredPowerAmpWeight: number,
): PowerAmpValidationResult {
  const required = requiresPowerAmplifiers(engineType);
  const computedWeight = required
    ? computePowerAmplifierWeight(totalEnergyWeaponWeight)
    : 0;

  const errors: Array<{ ruleId: string; message: string }> = [];

  if (required) {
    if (
      !isValidWeight(totalEnergyWeaponWeight) ||
      !isValidWeight(declaredPowerAmpWeight)
    ) {
      errors.push({
        ruleId: 'VAL-VEHICLE-POWER-AMP',
        message:
          `Power amplifiers required for ${engineType} engine with ${formatTonnage(totalEnergyWeaponWeight)}t of energy weapons — ` +
          `need ${formatTonnage(computedWeight)}t, found ${formatTonnage(declaredPowerAmpWeight)}t`,
      });
    } else if (totalEnergyWeaponWeight > 0) {
      // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 TestTank.java:744-760
      // defines amplifier tonnage; MekStation local policy overrides comparison
      // and presentation precision to integer hundredths (0.01 t).
      const declared = toTonnageHundredths(declaredPowerAmpWeight);
      const expected = toTonnageHundredths(computedWeight);
      if (
        declared === undefined ||
        expected === undefined ||
        declared < expected
      ) {
        errors.push({
          ruleId: 'VAL-VEHICLE-POWER-AMP',
          message:
            `Power amplifiers required for ${engineType} engine with ${formatTonnage(totalEnergyWeaponWeight)}t of energy weapons — ` +
            `need ${formatTonnage(computedWeight)}t, found ${formatTonnage(declaredPowerAmpWeight)}t`,
        });
      }
    }
  }

  return {
    isValid: errors.length === 0,
    required,
    computedWeight,
    errors,
  };
}
