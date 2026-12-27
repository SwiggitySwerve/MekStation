/**
 * Targeting Computer Equipment Utilities
 *
 * Weight and slots are variable based on direct fire weapon tonnage.
 */

import {
  getEquipmentCalculatorService,
  VARIABLE_EQUIPMENT,
} from '@/services/equipment/EquipmentCalculatorService';
import { TechBase } from '@/types/enums/TechBase';

export function getTargetingComputerFormulaId(techBase: TechBase): string {
  return techBase === TechBase.CLAN
    ? VARIABLE_EQUIPMENT.TARGETING_COMPUTER_CLAN
    : VARIABLE_EQUIPMENT.TARGETING_COMPUTER_IS;
}

/**
 * The calculator's figures for a targeting computer; undefined when no
 * direct-fire weapon tonnage is mounted.
 */
function targetingComputerProperties(
  directFireWeaponTonnage: number,
  techBase: TechBase,
) {
  if (directFireWeaponTonnage <= 0) return undefined;

  return getEquipmentCalculatorService().calculateProperties(
    getTargetingComputerFormulaId(techBase),
    { directFireWeaponTonnage },
  );
}

/**
 * Weight and critical slots of a targeting computer (1 slot per ton), each at
 * least 1; both are 0 without direct-fire weapon tonnage.
 * MegaMek 48fcb2f64: MiscType.java:614-616,12539-12544; RoundWeight.java:59-60,119-121,186-188.
 * Formula (gram-truncated whole-ton ceiling via FormulaEvaluator):
 * - IS: RoundWeight.nextTon(directFireWeaponTonnage / 4)
 * - Clan: RoundWeight.nextTon(directFireWeaponTonnage / 5)
 */
export function calculateTargetingComputerSize(
  directFireWeaponTonnage: number,
  techBase: TechBase,
): { weight: number; criticalSlots: number } {
  const result = targetingComputerProperties(directFireWeaponTonnage, techBase);
  return {
    weight: result ? Math.max(1, result.weight) : 0,
    criticalSlots: result ? Math.max(1, result.criticalSlots) : 0,
  };
}

/** Calculate targeting computer weight. */
export function calculateTargetingComputerWeight(
  directFireWeaponTonnage: number,
  techBase: TechBase,
): number {
  return calculateTargetingComputerSize(directFireWeaponTonnage, techBase)
    .weight;
}

/** Calculate targeting computer critical slots. */
export function calculateTargetingComputerSlots(
  directFireWeaponTonnage: number,
  techBase: TechBase,
): number {
  return calculateTargetingComputerSize(directFireWeaponTonnage, techBase)
    .criticalSlots;
}
