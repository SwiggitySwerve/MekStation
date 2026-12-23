/**
 * VAL-UNIV-016: Failed Equipment Validation
 *
 * Enforces MegaMek `showFailedEquip() && hasFailedEquipment(buff)` across all
 * active verifier profiles while excluding Infantry (`TestInfantry.java:176-307`).
 * Delegates ignore-list filtering and formatting to the single policy owner
 * (`packages/engine/src/utils/validation/failedEquipment.ts`).
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:43-45,61-63,93-94,110-112,144-145
 * - verifier/TestXMLOption.java:66-68,79-80,168-175,193-195
 * - verifier/EntityVerifier.java:79-95
 * - verifier/TestEntity.java:137-163,276-283,1624-1638
 * - verifier/TestMek.java:763, TestProtoMek.java:265, TestTank.java:420,
 *   TestSupportVehicle.java:1213, TestAero.java:825, TestSmallCraft.java:575,
 *   TestAdvancedAerospace.java:676, TestBattleArmor.java:1084
 * - verifier/TestInfantry.java:176-307 (does not check showFailedEquip / hasFailedEquipment)
 *
 * @spec openspec/specs/unit-validation-framework/spec.md
 */

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  type IUnitValidationContext,
  type IUnitValidationError,
  type IUnitValidationRuleDefinition,
  type IUnitValidationRuleResult,
  UnitValidationSeverity,
} from '@/types/validation/UnitValidationInterfaces';
import {
  failedEquipmentErrors,
  filterUnignoredFailedEquipment,
  type FailedEquipmentProfile,
} from '@/utils/validation/failedEquipment';

import {
  addRuleDiagnostic,
  createEmptyRuleResult,
  createRuleResult,
} from '../ruleResults';

/**
 * Map runtime `UnitType` to the pinned MegaMek verifier profile (`TestEntity.java:137-163`).
 * `UnitType.INFANTRY` is intentionally omitted because `TestInfantry.correctEntity`
 * (`TestInfantry.java:176-307`) never invokes `showFailedEquip` / `hasFailedEquipment`.
 */
const FAILED_EQUIPMENT_PROFILE_BY_UNIT_TYPE: Readonly<
  Partial<Record<UnitType, FailedEquipmentProfile>>
> = {
  [UnitType.BATTLEMECH]: 'mek',
  [UnitType.OMNIMECH]: 'mek',
  [UnitType.INDUSTRIALMECH]: 'mek',
  [UnitType.PROTOMECH]: 'protomek',
  [UnitType.VEHICLE]: 'tank',
  [UnitType.VTOL]: 'tank',
  [UnitType.SUPPORT_VEHICLE]: 'tank',
  [UnitType.AEROSPACE]: 'aero',
  [UnitType.CONVENTIONAL_FIGHTER]: 'aero',
  [UnitType.SMALL_CRAFT]: 'aero',
  [UnitType.DROPSHIP]: 'aero',
  [UnitType.JUMPSHIP]: 'aero',
  [UnitType.WARSHIP]: 'aero',
  [UnitType.SPACE_STATION]: 'aero',
  [UnitType.BATTLE_ARMOR]: 'ba',
};

export function resolveFailedEquipmentProfile(
  unitType: UnitType,
): FailedEquipmentProfile | undefined {
  return FAILED_EQUIPMENT_PROFILE_BY_UNIT_TYPE[unitType];
}

/**
 * VAL-UNIV-016: Failed Equipment Validation
 */
export const FailedEquipmentValidation: IUnitValidationRuleDefinition = {
  id: 'VAL-UNIV-016',
  name: 'Failed Equipment Validation',
  description:
    'Validate that all source equipment loaded with a recognized catalog identity',
  category: ValidationCategory.EQUIPMENT,
  applicableUnitTypes: 'ALL',
  priority: 16,

  canValidate(context: IUnitValidationContext): boolean {
    return (
      context.unit.failedEquipment !== undefined &&
      resolveFailedEquipmentProfile(context.unit.unitType) !== undefined
    );
  },

  validate(context: IUnitValidationContext): IUnitValidationRuleResult {
    const { unit } = context;
    const profile = resolveFailedEquipmentProfile(unit.unitType);
    if (
      !profile ||
      !unit.failedEquipment ||
      unit.failedEquipment.length === 0
    ) {
      return createEmptyRuleResult(this);
    }

    const unignored = filterUnignoredFailedEquipment(unit.failedEquipment, {
      profile,
    });
    if (unignored.length === 0) {
      return createEmptyRuleResult(this);
    }

    const messages = failedEquipmentErrors(unignored, { profile });
    const errors: IUnitValidationError[] = [];
    for (let i = 0; i < unignored.length; i++) {
      const name = unignored[i];
      addRuleDiagnostic(
        errors,
        this,
        UnitValidationSeverity.ERROR,
        messages[i] ?? `Equipment that Failed to Load: ${name}`,
        {
          field: 'failedEquipment',
          actual: name,
          suggestion:
            'Replace or remove unrecognized source equipment so every mount resolves to a valid catalog entry.',
          details: {
            relatedIds: [name],
          },
        },
      );
    }

    return createRuleResult(this, { errors });
  },
};
