import type { IPhysicalAttackInput, IPhysicalModifier } from './types';

import { usesCoreLargeInMelee } from '../coreRules';
import {
  canonicalUnitType,
  legacyOrMekUnitType,
} from './restrictionValidationShared';

/**
 * What the attacker carries and the target is (PhysicalAttackAction.java:
 * 181-304). Charge, Death from Above and push do not read that method and add
 * their own: ChargeAttackAction.java:296,406, DfaAttackAction.java:341-418,
 * PushAttackAction.java:370. The large weight class counts under the Core
 * house rule only (:216-219); a large support vehicle always does.
 */
export function appendBuildModifiers(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const { attackType } = input;
  const push = attackType === 'push';
  const charge = attackType === 'charge';
  if (
    !push &&
    !charge &&
    canonicalUnitType(input.targetUnitType) === 'battlearmor'
  ) {
    modifiers.push({
      name: 'Battle Armor target',
      value: 1,
      source: 'target-class',
    });
  }
  if (
    !push &&
    !charge &&
    attackType !== 'dfa' &&
    input.attackerHasModularArmor
  ) {
    modifiers.push({ name: 'Modular Armor', value: 1, source: 'other' });
  }
  if (
    !push &&
    !charge &&
    attackType !== 'dfa' &&
    input.targetIsLarge &&
    usesCoreLargeInMelee(input.optionalRules)
  ) {
    modifiers.push({ name: 'Large target', value: -1, source: 'target-class' });
  }
  // PhysicalAttackAction.java:230-232.
  if (!push && !charge && attackType !== 'dfa' && input.attackerTripodPilot) {
    modifiers.push({ name: 'Dedicated pilot', value: -1, source: 'other' });
  }
  // A large support vehicle is easier to strike
  // (PhysicalAttackAction.java:275-278).
  if (!push && !charge && attackType !== 'dfa' && input.targetIsLargeSupport) {
    modifiers.push({
      name: 'Large Support target',
      value: -2,
      source: 'target-class',
    });
  }
  if (
    !push &&
    input.attackerTonnage > 100 &&
    legacyOrMekUnitType(input.attackerUnitType)
  ) {
    modifiers.push({ name: 'Superheavy attacker', value: 1, source: 'other' });
  }
  if (input.hasIndustrialTSM) {
    modifiers.push({ name: 'Industrial TSM', value: 2, source: 'myomer' });
  }
}
