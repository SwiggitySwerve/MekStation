import type { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';

/**
 * Vehicle validation rule owner. The Tank, VTOL and support-vehicle handlers pass their parsed source facts.
 */
import {
  getTankMaxTonnage,
  getSupportVehicleMaxTonnage,
  VTOL_TONNAGE,
} from '@/services/construction/constructionConstants';
import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import { VTOLLocation } from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { c3NetworkErrors } from '@/utils/equipment/c3Equipment';
import {
  nonPositiveTonnageErrors,
  pushTonnageRangeErrors,
} from '@/utils/validation/unitTonnage';

import type { VehicleSlotUnit } from './itemSlots';

import { mixedTechnologyErrors } from '../mixedTechnology';
import { VTOL_MAX_ROTOR_ARMOR } from './armorLimits';
import { validateVehicleEngine } from './engine';
import {
  validateCombatVehicleEquipment,
  validateSupportVehicleEquipment,
} from './equipmentValidation';
import {
  resolveVehicleTechSide,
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

/** Keep the origin with the message so consumers never have to parse a sentence. */
export enum VehicleSourceField {
  ARMOR = 'armor',
  EQUIPMENT = 'equipment',
  FUEL = 'fuel',
  MOVEMENT = 'movement',
  TONNAGE = 'tonnage',
  YEAR = 'year',
}

export interface IVehicleArmorExcess {
  readonly allocated: number;
  readonly limit: number;
  readonly excess: number;
}

interface IVehicleSourceIssue {
  readonly armorExcess?: IVehicleArmorExcess;
  readonly sourceField: VehicleSourceField;
  readonly message: string;
}

function issues(
  sourceField: VehicleSourceField,
  messages: readonly string[],
): IVehicleSourceIssue[] {
  return messages.map((message) => ({ sourceField, message }));
}
interface CommonVehicleRuleInput extends VehicleSlotUnit {
  readonly motionType: GroundMotionType;
  readonly movement: VehicleSlotUnit['movement'] & {
    readonly cruiseMP: number;
  };
  readonly techBase: string;
  readonly rulesLevel?: string;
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
  const { errors, warnings } = getVehicleSourceIssues(unit, validationYear);
  return { errors: errors.map(({ message }) => message), warnings, infos: [] };
}

export function getVehicleSourceIssues(
  unit: VehicleSourceRuleInput,
  validationYear?: number,
): { errors: IVehicleSourceIssue[]; warnings: string[] } {
  const errors = issues(
    VehicleSourceField.TONNAGE,
    nonPositiveTonnageErrors(unit.tonnage),
  );
  if (errors.length > 0) return { errors, warnings: [] };
  const result = familyRules(unit, validationYear);
  const equipment = unit.equipment.map((mount) => mount.equipmentId);
  result.errors.push(
    ...issues(VehicleSourceField.EQUIPMENT, [
      ...mixedTechnologyErrors({
        rulesLevel: unit.rulesLevel,
        ...resolveVehicleTechSide(unit),
        equipment,
      }),
      ...c3NetworkErrors(equipment),
    ]),
  );
  return result;
}

function familyRules(unit: VehicleSourceRuleInput, validationYear?: number) {
  switch (unit.unitType) {
    case UnitType.VEHICLE:
      return combatRules(unit, validationYear);
    case UnitType.VTOL:
      return vtolRules(unit, validationYear);
    case UnitType.SUPPORT_VEHICLE:
      return supportRules(unit, validationYear);
  }
}

function armorIssues(unit: VehicleSourceRuleInput): IVehicleSourceIssue[] {
  const errors = issues(
    VehicleSourceField.ARMOR,
    unit.armorLayoutError ? [unit.armorLayoutError] : [],
  );
  const { totalArmorPoints: allocated, maxArmorPoints: limit } = unit;
  if (allocated > limit) {
    errors.push({
      sourceField: VehicleSourceField.ARMOR,
      message: `Total armor (${allocated}) exceeds maximum (${limit})`,
      armorExcess: { allocated, limit, excess: allocated - limit },
    });
  }
  return errors;
}

function combatRules(
  unit: VehicleSourceRuleInput & { readonly unitType: UnitType.VEHICLE },
  validationYear?: number,
) {
  const errors = issues(
    VehicleSourceField.EQUIPMENT,
    validateCombatVehicleEquipment(unit),
  );
  const warnings: string[] = [];

  // Tonnage limits
  const tonnageErrors: string[] = [];
  pushTonnageRangeErrors(tonnageErrors, unit.tonnage, {
    label: 'Vehicle',
    min: 1,
    max: getTankMaxTonnage(unit.motionType, unit.isSuperheavy),
    minText: '1',
  });
  errors.push(...issues(VehicleSourceField.TONNAGE, tonnageErrors));

  // Movement validation
  if (unit.movement.cruiseMP < 1 && !unit.isTrailer) {
    errors.push({
      sourceField: VehicleSourceField.MOVEMENT,
      message: 'Non-trailer vehicles must have at least 1 cruise MP',
    });
  }

  if (blkEngineName(unit.engineType) === 'NONE') {
    errors.push(
      ...issues(
        VehicleSourceField.MOVEMENT,
        validateVehicleEngine(
          unit.tonnage,
          unit.movement.cruiseMP,
          null,
          unit.motionType,
        ).errors.map(({ message }) => message),
      ),
    );
  }

  errors.push(...armorIssues(unit));
  errors.push(
    ...issues(
      VehicleSourceField.YEAR,
      vehicleIntroYearErrors(unit, validationYear),
    ),
  );

  // Motion type specific validations
  if (unit.motionType === GroundMotionType.HOVER && unit.tonnage > 50) {
    warnings.push('Hover vehicles over 50 tons are rare');
  }

  return { errors, warnings };
}

function vtolRules(
  unit: VehicleSourceRuleInput & { readonly unitType: UnitType.VTOL },
  validationYear?: number,
) {
  const errors = issues(
    VehicleSourceField.EQUIPMENT,
    validateCombatVehicleEquipment(unit, true),
  );
  const warnings: string[] = [];

  const tonnageErrors: string[] = [];
  pushTonnageRangeErrors(tonnageErrors, unit.tonnage, {
    label: 'VTOL',
    min: VTOL_TONNAGE.min,
    max: VTOL_TONNAGE.max,
  });
  errors.push(...issues(VehicleSourceField.TONNAGE, tonnageErrors));

  // Movement validation
  if (unit.movement.cruiseMP < 1) {
    errors.push({
      sourceField: VehicleSourceField.MOVEMENT,
      message: 'VTOLs must have at least 1 cruise MP',
    });
  }

  errors.push(...armorIssues(unit));
  errors.push(
    ...issues(
      VehicleSourceField.YEAR,
      vehicleIntroYearErrors(unit, validationYear),
    ),
  );

  const rotorArmor = unit.armorByLocation?.[VTOLLocation.ROTOR] || 0;
  if (rotorArmor > VTOL_MAX_ROTOR_ARMOR) {
    warnings.push(
      `VTOL rotor armor exceeds typical maximum of ${VTOL_MAX_ROTOR_ARMOR} points`,
    );
  }

  return { errors, warnings };
}

function supportRules(
  unit: VehicleSourceRuleInput & {
    readonly unitType: UnitType.SUPPORT_VEHICLE;
  },
  validationYear?: number,
) {
  const errors = [
    ...issues(VehicleSourceField.FUEL, validateSupportVehicleFuelRules(unit)),
    ...issues(
      VehicleSourceField.EQUIPMENT,
      validateSupportVehicleEquipment(unit),
    ),
    ...issues(
      VehicleSourceField.YEAR,
      vehicleIntroYearErrors(unit, validationYear),
    ),
  ];

  // The size class comes from the one owner (engine.ts), so it always agrees
  // with the tonnage; only the movement-mode ceiling is checked here.
  const maxTonnage = getSupportVehicleMaxTonnage(unit.motionType);
  if (unit.tonnage > maxTonnage) {
    errors.push({
      sourceField: VehicleSourceField.TONNAGE,
      message: `${unit.motionType} support vehicles cannot exceed ${maxTonnage} tons`,
    });
  }

  errors.push(...armorIssues(unit));
  errors.push(
    ...issues(
      VehicleSourceField.ARMOR,
      unit.armorSourceError
        ? [unit.armorSourceError]
        : validateSupportVehicleArmorRules(unit),
    ),
  );

  return { errors, warnings: [] };
}
