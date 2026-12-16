/**
 * buildInfantryUnitObject — infantry store → record-sheet unit object
 *
 * Pure builder mapping the infantry store's fields onto the
 * `IInfantryRecordSheetUnitInput` shape consumed by
 * `RecordSheetService.extractData`. The `unitType` hint resolves via
 * `dispatchTargetFromUnit` to the `'infantry'` dispatch kind.
 *
 * @spec openspec/changes/wire-non-mech-customizer-preview/specs/record-sheet-export/spec.md
 *        Requirement: Customizer Non-Mech Preview And Export Path
 */

import type { IInfantryRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { InfantryState } from '@/stores/infantryState';
import type { IInfantryFieldGun } from '@/types/unit/InfantryInterfaces';

import {
  calculateInfantryTransportWeight,
  isInfantryBVWeaponError,
} from '@/stores/infantryState';
import { IPlatoonComposition } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { resolveEffectiveInfantryMotion } from '@/utils/construction/infantry/infantryEffectiveFacts';

import {
  buildRecordSheetUnitIdentity,
  type RecordSheetUnitIdentityInput,
} from '../preview/recordSheetUnitIdentity';

/** Store fields the infantry unit-object builder reads. */
export interface InfantryUnitObjectInput extends RecordSheetUnitIdentityInput {
  source?: InfantryState;
  platoonComposition: IPlatoonComposition;
  infantryMotive: string;
  armorKit: InfantryArmorKit;
  primaryWeapon: string;
  primaryWeaponId?: string;
  secondaryWeapon?: string;
  secondaryWeaponId?: string;
  secondaryWeaponCount: number;
  fieldGuns: readonly IInfantryFieldGun[];
  specialization: InfantrySpecialization;
  hasAntiMechTraining: boolean;
}

/**
 * Build the discriminated infantry unit object for the record-sheet service.
 *
 * The full source supplies nominal BV and carrying/transport tonnage through
 * their pinned owners. Legacy partial inputs without `source` leave transport
 * tonnage unavailable (`Number.NaN`) rather than fabricating `0` or an estimate.
 * Composition, weapons and field guns pass through by name / id.
 *
 * A weapon BV cannot price leaves BV unavailable: the sheet still renders,
 * prints 'BV unavailable' and marks the weapon the extractor cannot resolve.
 */
export function buildInfantryUnitObject(
  input: InfantryUnitObjectInput,
): IInfantryRecordSheetUnitInput {
  const bv = input.source ? infantryBV(input.source) : undefined;
  const motion = input.source && resolveEffectiveInfantryMotion(input.source);
  return {
    ...buildRecordSheetUnitIdentity({
      ...input,
      tonnage: input.source
        ? calculateInfantryTransportWeight(input.source)
        : Number.NaN,
    }),
    battleValue: bv?.final,
    // Dispatch hint — resolves to the 'infantry' kind.
    unitType: 'infantry',
    platoonComposition: input.platoonComposition,
    infantryMotive: String(input.infantryMotive),
    movement:
      input.source && motion?.ok
        ? {
            declaration: motion.motiveType,
            groundMP: input.source.groundMP,
            jumpMP: input.source.jumpMP,
            umuMP: input.source.umuMP,
          }
        : undefined,
    armorKit: String(input.armorKit),
    primaryWeapon: input.primaryWeapon,
    primaryWeaponId: input.primaryWeaponId,
    secondaryWeapon: input.secondaryWeapon,
    secondaryWeaponId: input.secondaryWeaponId,
    secondaryWeaponCount: input.secondaryWeaponCount,
    fieldGuns: [...input.fieldGuns],
    specialization: String(input.specialization),
    hasAntiMechTraining: input.hasAntiMechTraining,
  };
}

function infantryBV(source: InfantryState) {
  try {
    const bv = calculateBattleValueForUnit({
      unitType: source.unitType,
      editorState: source,
    });
    if (bv.kind !== 'infantry') throw new TypeError('Expected infantry BV');
    return bv.breakdown;
  } catch (error) {
    if (isInfantryBVWeaponError(error)) return undefined;
    throw error;
  }
}
