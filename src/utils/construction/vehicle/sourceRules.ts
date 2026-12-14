/** Vehicle validation rule owner. The Tank, VTOL and support-vehicle handlers pass their parsed source facts. */
import {
  getTankMaxTonnage,
  getSupportVehicleMaxTonnage,
  VTOL_TONNAGE,
} from '@/services/construction/constructionConstants';
import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import { VTOLLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import {
  nonPositiveTonnageErrors,
  pushTonnageRangeErrors,
} from '@/utils/validation/unitTonnage';

import type { VehicleSlotUnit } from './itemSlots';

import { validateVehicleEngine } from './engine';
import {
  validateCombatVehicleEquipment,
  validateSupportVehicleEquipment,
} from './equipmentValidation';
import {
  vehicleIntroYearErrors,
  type VehicleSourceTechnologySlice,
} from './introYear';
import {
  validateSupportVehicleArmorRules,
  type SupportPatchworkArmorSlice,
} from './supportArmorRules';
import { validateSupportVehicleFuelRules } from './supportFuelRules';
export interface VehicleSourceRuleResult {
  errors: string[];
  warnings: string[];
  infos: string[];
}
interface CommonVehicleRuleInput extends VehicleSlotUnit {
  readonly motionType: GroundMotionType;
  readonly movement: VehicleSlotUnit['movement'] & {
    readonly cruiseMP: number;
  };
  readonly techBase: string;
  readonly sourceTechnology?: VehicleSourceTechnologySlice;
  readonly metadata: { readonly year: number };
  readonly originalBuildYear?: number;
  readonly isOmni?: boolean;
  readonly patchworkArmors?: readonly SupportPatchworkArmorSlice[];
  readonly totalArmorPoints: number;
  readonly maxArmorPoints: number;
  readonly armorLayoutError?: string;
  readonly armorSourceError?: string;
  readonly armorByLocation: Readonly<Partial<Record<string, number>>>;
  readonly isTrailer?: boolean;
}
export type VehicleSourceRuleInput = CommonVehicleRuleInput &
  (
    | { readonly unitType: UnitType.VEHICLE; readonly isSuperheavy: boolean }
    | { readonly unitType: UnitType.VTOL }
    | {
        readonly unitType: UnitType.SUPPORT_VEHICLE;
        readonly sizeClass: SupportVehicleSizeClass;
        readonly engineTechRating?: number;
        readonly fuelTonnage?: number;
        readonly barRating?: number | null;
        readonly usesBarArmor?: boolean;
        readonly armorTechRating?: number;
      }
  );
export function validateVehicleSourceRules(
  unit: VehicleSourceRuleInput,
  validationYear?: number,
): VehicleSourceRuleResult {
  const errors = nonPositiveTonnageErrors(unit.tonnage);
  if (errors.length > 0) return { errors, warnings: [], infos: [] };
  switch (unit.unitType) {
    case UnitType.VEHICLE:
      return combatRules(unit, validationYear);
    case UnitType.VTOL:
      return vtolRules(unit, validationYear);
    case UnitType.SUPPORT_VEHICLE:
      return supportRules(unit, validationYear);
  }
}
function combatRules(
  unit: VehicleSourceRuleInput & { readonly unitType: UnitType.VEHICLE },
  validationYear?: number,
): VehicleSourceRuleResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const infos: string[] = [];
  errors.push(...validateCombatVehicleEquipment(unit));

  // Tonnage limits
  pushTonnageRangeErrors(errors, unit.tonnage, {
    label: 'Vehicle',
    min: 1,
    max: getTankMaxTonnage(unit.motionType, unit.isSuperheavy),
    minText: '1',
  });

  // Movement validation
  if (unit.movement.cruiseMP < 1 && !unit.isTrailer) {
    errors.push('Non-trailer vehicles must have at least 1 cruise MP');
  }

  if (blkEngineName(unit.engineType) === 'NONE') {
    errors.push(
      ...validateVehicleEngine(
        unit.tonnage,
        unit.movement.cruiseMP,
        null,
        unit.motionType,
      ).errors.map(({ message }) => message),
    );
  }

  // Armor validation
  if (unit.armorLayoutError) errors.push(unit.armorLayoutError);
  if (unit.totalArmorPoints > unit.maxArmorPoints) {
    errors.push(
      `Total armor (${unit.totalArmorPoints}) exceeds maximum (${unit.maxArmorPoints})`,
    );
  }

  errors.push(...vehicleIntroYearErrors(unit, validationYear));

  // Motion type specific validations
  if (unit.motionType === GroundMotionType.HOVER && unit.tonnage > 50) {
    warnings.push('Hover vehicles over 50 tons are rare');
  }

  return { errors, warnings, infos };
}

function vtolRules(
  unit: VehicleSourceRuleInput & { readonly unitType: UnitType.VTOL },
  validationYear?: number,
): VehicleSourceRuleResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const infos: string[] = [];
  errors.push(...validateCombatVehicleEquipment(unit, true));

  pushTonnageRangeErrors(errors, unit.tonnage, {
    label: 'VTOL',
    min: VTOL_TONNAGE.min,
    max: VTOL_TONNAGE.max,
  });

  // Movement validation
  if (unit.movement.cruiseMP < 1) {
    errors.push('VTOLs must have at least 1 cruise MP');
  }

  // Armor validation
  if (unit.armorLayoutError) errors.push(unit.armorLayoutError);
  if (unit.totalArmorPoints > unit.maxArmorPoints) {
    errors.push(
      `Total armor (${unit.totalArmorPoints}) exceeds maximum (${unit.maxArmorPoints})`,
    );
  }

  errors.push(...vehicleIntroYearErrors(unit, validationYear));

  // Rotor cannot be armored beyond 2 points
  const rotorArmor = unit.armorByLocation?.[VTOLLocation.ROTOR] || 0;
  if (rotorArmor > 2) {
    warnings.push('VTOL rotor armor exceeds typical maximum of 2 points');
  }

  return { errors, warnings, infos };
}

function supportRules(
  unit: VehicleSourceRuleInput & {
    readonly unitType: UnitType.SUPPORT_VEHICLE;
  },
  validationYear?: number,
): VehicleSourceRuleResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const infos: string[] = [];
  errors.push(...validateSupportVehicleFuelRules(unit));
  errors.push(...validateSupportVehicleEquipment(unit));
  errors.push(...vehicleIntroYearErrors(unit, validationYear));

  // The size class comes from the one owner (engine.ts), so it always agrees
  // with the tonnage; only the movement-mode ceiling is checked here.
  const maxTonnage = getSupportVehicleMaxTonnage(unit.motionType);
  if (unit.tonnage > maxTonnage) {
    errors.push(
      `${unit.motionType} support vehicles cannot exceed ${maxTonnage} tons`,
    );
  }

  // Armor validation
  if (unit.armorLayoutError) errors.push(unit.armorLayoutError);
  if (unit.totalArmorPoints > unit.maxArmorPoints) {
    errors.push(
      `Total armor (${unit.totalArmorPoints}) exceeds maximum (${unit.maxArmorPoints})`,
    );
  }
  if (unit.armorSourceError) errors.push(unit.armorSourceError);
  else errors.push(...validateSupportVehicleArmorRules(unit));

  return { errors, warnings, infos };
}
